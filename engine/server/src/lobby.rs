//! Finds rooms and opens new ones.
use crate::room::{In, Room};
use crate::talk::Listing;
use rand::Rng;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

struct Door {
    to: mpsc::Sender<In>,
    listing: Arc<Mutex<Option<Listing>>>,
}
#[derive(Default)]
pub struct Lobby(Mutex<HashMap<String, Door>>);

const MOST_ROOMS: usize = 2000;
/// No vowels and nothing that looks like a number, so codes are easy to read out and never spell a word.
const LETTERS: &[u8] = b"BCDFGHJKLMNPQRSTVWXZ";

impl Lobby {
    fn doors(&self) -> std::sync::MutexGuard<'_, HashMap<String, Door>> {
        let mut d = self.0.lock().expect("lobby");
        d.retain(|_, r| !r.to.is_closed());
        d
    }
    pub fn make(&self, open: bool) -> Option<(String, mpsc::Sender<In>)> {
        let mut d = self.doors();
        if d.len() >= MOST_ROOMS {
            return None;
        }
        let code = loop {
            let c: String = (0..4).map(|_| char::from(LETTERS[rand::rng().random_range(0..LETTERS.len())])).collect();
            if !d.contains_key(&c) {
                break c;
            }
        };
        let (to, inbox) = mpsc::channel(256);
        let listing = Arc::new(Mutex::new(None));
        tokio::spawn(Room::new(code.clone(), open, listing.clone()).run(inbox));
        d.insert(code.clone(), Door { to: to.clone(), listing });
        Some((code, to))
    }
    pub fn door(&self, code: &str) -> Option<mpsc::Sender<In>> {
        self.doors().get(&code.to_ascii_uppercase()).map(|d| d.to.clone())
    }
    pub fn open(&self) -> Vec<Listing> {
        let mut l: Vec<_> = self.doors().values().filter_map(|d| d.listing.lock().expect("listing").clone()).collect();
        l.sort_by(|a, b| (a.playing, b.people).cmp(&(b.playing, a.people)));
        l.truncate(12);
        l
    }
    pub fn count(&self) -> usize {
        self.doors().len()
    }
}
