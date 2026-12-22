//! What the two ends say to each other outside play. Play itself is binary: inputs up, snapshots down.
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase", deny_unknown_fields)]
pub enum Ask {
    Hello { name: String },
    Rooms,
    Make { open: bool },
    Find,
    Join { code: String },
    Back { code: String, token: String },
    Side { team: u8 },
    Set { level: Option<u8>, raids: Option<u8>, open: Option<bool> },
    Start,
    Leave,
}

#[derive(Clone, Debug, Serialize)]
pub struct Person {
    pub id: u8,
    pub name: String,
    pub team: u8,
    pub host: bool,
}
#[derive(Clone, Debug, Serialize)]
pub struct Listing {
    pub code: String,
    pub host: String,
    pub people: usize,
    pub playing: bool,
}
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Tell {
    Rooms {
        rooms: Vec<Listing>,
    },
    Room {
        code: String,
        me: u8,
        people: Vec<Person>,
        open: bool,
        level: u8,
        raids: u8,
        playing: bool,
    },
    /// Kept by the page, so a dropped connection can take its own seat back.
    Token {
        token: String,
    },
    Begin {
        config: Vec<u8>,
        seats: Vec<[u8; 3]>,
        me: u8,
    },
    Seats {
        seats: Vec<[u8; 3]>,
    },
    End,
    No {
        say: &'static str,
    },
}

pub fn clean(name: &str) -> String {
    let s: String = name.chars().filter(|c| c.is_alphanumeric() || " _-.".contains(*c)).take(12).collect();
    let s = s.trim();
    if s.is_empty() { "Player".into() } else { s.into() }
}
