//! Every room by its code.
use crate::log::Store;
use crate::room::{Card, In, Pulse, Room};
use rand::Rng;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

/// Letters and digits nobody mixes up when a code is read out.
const LETTERS: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE: usize = 5;
/// Room for everything thirty people may send between two ticks, and a burst after a stall.
const INBOX: usize = 512;

pub type Door = mpsc::Sender<In>;
type Rooms = Arc<Mutex<HashMap<String, (Door, Arc<Mutex<Card>>)>>>;

pub struct Lobby {
    rooms: Rooms,
    most: usize,
    store: Store,
    half: Option<u16>,
    pub pulse: Arc<Pulse>,
}

/// Takes a room off the list however it ends, even by a panic.
struct Listed(Rooms, String);
impl Drop for Listed {
    fn drop(&mut self) {
        self.0.lock().expect("rooms").remove(&self.1);
    }
}

impl Lobby {
    pub fn new(most: usize, store: Store, half: Option<u16>) -> Lobby {
        Lobby { rooms: Rooms::default(), most, store, half, pulse: Arc::default() }
    }

    /// `None` when the server is full.
    pub fn make(&self, open: bool, quick: bool) -> Option<Door> {
        let (door, inbox) = mpsc::channel(INBOX);
        let card = Arc::new(Mutex::new(Card { open, ..Card::default() }));
        let mut rooms = self.rooms.lock().expect("rooms");
        if rooms.len() >= self.most {
            return None;
        }
        let mut rng = rand::rng();
        let code = loop {
            let code: String = (0..CODE).map(|_| LETTERS[rng.random_range(0..LETTERS.len())] as char).collect();
            if !rooms.contains_key(&code) {
                break code;
            }
        };
        rooms.insert(code.clone(), (door.clone(), card.clone()));
        let (listed, room) = (Listed(self.rooms.clone(), code.clone()), Room::new(code, open, quick, card, self.store.clone(), self.pulse.clone(), self.half));
        tokio::spawn(async move {
            room.run(inbox).await;
            drop(listed);
        });
        Some(door)
    }

    pub fn door(&self, code: &str) -> Option<Door> {
        let code = code.trim().to_ascii_uppercase();
        self.rooms.lock().expect("rooms").get(&code).map(|r| r.0.clone())
    }

    /// Open rooms with a place on `side`, the fullest first and those still waiting before those already playing.
    pub fn open(&self, side: u8) -> Vec<Door> {
        let rooms = self.rooms.lock().expect("rooms");
        let mut open: Vec<(Card, Door)> = rooms
            .values()
            .map(|(door, card)| (*card.lock().expect("card"), door.clone()))
            .filter(|(c, _)| c.open && c.free.iter().enumerate().any(|(s, &n)| n > 0 && (side > 1 || side as usize == s)))
            .collect();
        open.sort_by_key(|(c, _)| (c.playing, std::cmp::Reverse(c.people)));
        open.truncate(4);
        open.into_iter().map(|(_, door)| door).collect()
    }

    /// Rooms, people in them, and rooms with a match on.
    pub fn count(&self) -> [usize; 3] {
        let rooms = self.rooms.lock().expect("rooms");
        rooms.values().map(|(_, c)| *c.lock().expect("card")).fold([rooms.len(), 0, 0], |[r, p, m], c| [r, p + c.people as usize, m + c.playing as usize])
    }
}
