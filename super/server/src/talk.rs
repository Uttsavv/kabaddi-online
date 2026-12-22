//! What a page and the server can say to each other.
use crate::wire::{Bytes, Talk, messages, record};

/// Sides 0 and 1 play. `WATCH` sits beside the court and `ANY` lets the server choose.
pub const WATCH: u8 = 2;
pub const ANY: u8 = 3;
pub const NAME: usize = 16;

messages! {
    pub enum Ask {
        Create = 1 { name: String, open: bool },
        Join = 2 { code: String, name: String, side: u8 },
        Quick = 3 { name: String, side: u8 },
        Back = 4 { code: String, token: String },
        Leave = 5 {},
        Sit = 6 { side: u8, slot: u8 },
        Ready = 7 { on: bool },
        Start = 8 {},
        Place = 9 { who: u8, side: u8, slot: u8 },
        Set = 10 { level: u8, minutes: u8, open: bool },
        Ping = 11 { at: u32 },
    }
}

messages! {
    pub enum Tell {
        Welcome = 1 { me: u8, code: String, token: String },
        Room = 2 { host: u8, open: bool, quick: bool, playing: bool, level: u8, minutes: u8, starts: u8, people: Vec<Person> },
        No = 3 { why: u8 },
        Pong = 4 { at: u32 },
        End = 5 { score0: u8, score1: u8, hash: u32, record: String },
    }
}

record! {
    pub struct Person {
        pub id: u8,
        pub name: String,
        pub side: u8,
        pub slot: u8,
        pub ready: bool,
        pub here: bool,
        pub away: bool,
    }
}

/// First byte of the two messages that have their own packing.
pub const MOVES: u8 = 32;
pub const FRAME: u8 = 33;

macro_rules! refusals {
    ($($n:ident = $s:literal),*) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        #[repr(u8)]
        pub enum No { $($n),* }
        impl No { pub const NAMES: &'static [&'static str] = &[$($s),*]; }
    };
}
refusals! {
    Version = "version", NoRoom = "noRoom", Full = "full", Busy = "busy", TooFast = "tooFast", Taken = "taken", NotHost = "notHost",
    NotReady = "notReady", Playing = "playing", Elsewhere = "elsewhere", Closed = "closed", Nonsense = "nonsense"
}
impl From<No> for Tell {
    fn from(why: No) -> Tell {
        Tell::No { why: why as u8 }
    }
}

pub const TOUCH: u8 = 1;
pub const DODGE: u8 = 2;
pub const SWAP: u8 = 4;

/// One tick of one person: the stick as two signed bytes and the buttons held.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Move {
    pub x: i8,
    pub z: i8,
    pub buttons: u8,
}
pub const BATCH: usize = 16;
/// Largest message a page may send.
pub const LONGEST: usize = 160;

#[derive(Clone, Copy, Debug)]
pub struct Moves {
    pub first: u32,
    count: u8,
    all: [Move; BATCH],
}

impl Moves {
    pub fn new(first: u32, moves: &[Move]) -> Moves {
        let mut all = [Move::default(); BATCH];
        let count = moves.len().min(BATCH);
        all[..count].copy_from_slice(&moves[..count]);
        Moves { first, count: count as u8, all }
    }
    pub fn list(&self) -> &[Move] {
        &self.all[..self.count as usize]
    }
    pub fn encode(&self) -> Vec<u8> {
        let mut o = vec![MOVES];
        self.first.put(&mut o);
        for m in self.list() {
            o.extend([m.x as u8, m.z as u8, m.buttons]);
        }
        o
    }
    pub fn decode(b: &[u8]) -> Option<Moves> {
        let mut r = Bytes(b.strip_prefix(&[MOVES])?);
        let first = u32::get(&mut r)?;
        let (list, rest) = r.0.as_chunks::<3>();
        if !rest.is_empty() || list.is_empty() || list.len() > BATCH {
            return None;
        }
        let mut all = [Move::default(); BATCH];
        for (to, [x, z, buttons]) in all.iter_mut().zip(list) {
            *to = Move { x: (*x as i8).max(-127), z: (*z as i8).max(-127), buttons: buttons & (TOUCH | DODGE | SWAP) };
        }
        Some(Moves { first, count: list.len() as u8, all })
    }
}

/// A name fit to show to others: no control or direction characters, no empty ones, not too long.
pub fn clean(name: &str) -> String {
    let hidden = |c: char| c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}');
    let name: String = name.chars().filter(|&c| !hidden(c)).take(NAME).collect();
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() { "Player".into() } else { name }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_come_back() {
        let person = Person { id: 3, name: "कबड्डी".into(), side: 1, slot: 6, ready: true, here: false, away: false };
        let tell = Tell::Room { host: 1, open: true, quick: false, playing: false, level: 2, minutes: 3, starts: 0, people: vec![person; 14] };
        assert_eq!(Tell::decode(&tell.encode()), Some(tell));
        let ask = Ask::Join { code: "ABCDE".into(), name: "A".into(), side: ANY };
        assert_eq!(Ask::decode(&ask.encode()), Some(ask.clone()));
        let mut long = ask.encode();
        long.push(0);
        assert_eq!(Ask::decode(&long), None);
        assert_eq!(Ask::decode(&long[..4]), None);
    }

    #[test]
    fn moves_are_clamped() {
        let m = Moves::decode(&[MOVES, 1, 0, 0, 0, 128, 127, 255]).unwrap();
        assert_eq!((m.first, m.list()), (1, &[Move { x: -127, z: 127, buttons: 7 }][..]));
        for bad in [&[][..], &[MOVES], &[MOVES, 0, 0, 0, 0], &[MOVES, 0, 0, 0, 0, 1], &[&[MOVES, 0, 0, 0, 0][..], &[1; 51]].concat()] {
            assert!(Moves::decode(bad).is_none());
        }
    }

    #[test]
    fn names_are_tidied() {
        assert_eq!(clean("  a\u{202e}b \n  c "), "ab c");
        assert_eq!(clean("\u{200b}\t"), "Player");
        assert_eq!(clean(&"x".repeat(90)).len(), NAME);
    }
}
