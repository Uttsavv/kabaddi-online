//! Everything that went into a match, so that anybody with the sim can play it again and get the same result.
use crate::image::sim_version;
use crate::talk::{DODGE, Move, TOUCH};
use crate::watch::Signal;
use crate::wire::{Bytes, Talk};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::sync::mpsc;
use super_sim::math::v2;
use super_sim::wire::{self as fixed, Reader, Writer};
use super_sim::world::{PLAYERS, Sim, TEAM};
use super_sim::{Config, Input, Phase};

const MAGIC: &[u8; 4] = b"KLG1";
const FREE: u8 = 16;
const CAPTAIN: u8 = 32;
const CHECK: u8 = 48;
const END: u8 = 49;
const SIGNAL: u8 = 50;
/// Ticks between two hashes, so that a match that differs shows where.
const CHECK_EVERY: u32 = 600;
const CHUNK: usize = 4096;
/// Longest match anybody can ask for, many times over.
const TICKS: u32 = 60 * 60 * 60 * 2;

pub fn input(m: Move) -> Input {
    Input { stick: v2(m.x as f32 / 127.0, m.z as f32 / 127.0), touch: m.buttons & TOUCH != 0, dodge: m.buttons & DODGE != 0 }
}

/// Appends to files on a thread of its own, so that a slow disk never holds up a tick.
#[derive(Clone)]
pub struct Store(Option<mpsc::Sender<(String, Vec<u8>)>>);

impl Store {
    pub fn new(folder: Option<PathBuf>) -> Store {
        let Some(folder) = folder else { return Store(None) };
        let (tx, rx) = mpsc::channel::<(String, Vec<u8>)>();
        std::thread::spawn(move || {
            for (name, bytes) in rx {
                let file = OpenOptions::new().create(true).append(true).open(folder.join(&name));
                if let Err(e) = file.and_then(|mut f| f.write_all(&bytes)) {
                    eprintln!("log {name}: {e}");
                }
            }
        });
        Store(Some(tx))
    }
}

pub struct Log {
    pub id: String,
    store: Store,
    buf: Vec<u8>,
    last: [Option<Move>; PLAYERS],
    captain: [u8; 2],
    at: u32,
}

impl Log {
    pub fn new(store: Store, config: &Config) -> Log {
        let mut buf = MAGIC.to_vec();
        buf.extend(sim_version());
        let mut room = [0; 64];
        let mut w = Writer { buf: &mut room, at: 0 };
        fixed::Wire::put(config, &mut w);
        let size = w.at;
        buf.push(size as u8);
        buf.extend(&room[..size]);
        Log { id: format!("{:016x}", rand::random::<u64>()), store, buf, last: [None; PLAYERS], captain: config.captain, at: 0 }
    }

    fn note(&mut self, tick: u32, tag: u8, body: &[u8]) {
        let mut wait = tick - self.at;
        self.at = tick;
        while wait > 127 {
            self.buf.push(wait as u8 | 128);
            wait >>= 7;
        }
        self.buf.extend([wait as u8, tag]);
        self.buf.extend(body);
        if self.buf.len() >= CHUNK {
            self.flush();
        }
    }
    fn flush(&mut self) {
        let bytes = std::mem::take(&mut self.buf);
        if let Some(tx) = &self.store.0 {
            let _ = tx.send((format!("{}.klog", self.id), bytes));
        }
    }

    /// What is about to go into the step that makes `tick`.
    pub fn step(&mut self, tick: u32, captain: [u8; 2], moves: &[Option<Move>; PLAYERS]) {
        for (s, &slot) in captain.iter().enumerate() {
            if self.captain[s] != slot {
                self.note(tick, CAPTAIN + s as u8, &[slot]);
            }
        }
        self.captain = captain;
        for (i, &m) in moves.iter().enumerate() {
            if self.last[i] != m {
                self.last[i] = m;
                match m {
                    Some(m) => self.note(tick, i as u8, &[m.x as u8, m.z as u8, m.buttons]),
                    None => self.note(tick, FREE + i as u8, &[]),
                }
            }
        }
    }
    pub fn check(&mut self, sim: &Sim) {
        if sim.tick.is_multiple_of(CHECK_EVERY) {
            self.note(sim.tick, CHECK, &sim.hash().to_le_bytes());
        }
    }
    pub fn signal(&mut self, tick: u32, seat: u8, s: Signal) {
        self.note(tick, SIGNAL, &[seat, s.what as u8, s.count, s.median, s.spread]);
    }
    pub fn end(&mut self, sim: &Sim) {
        let [a, b, c, d] = sim.hash().to_le_bytes();
        self.note(sim.tick, END, &[a, b, c, d, sim.score[0], sim.score[1]]);
        self.flush();
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Replay {
    pub ticks: u32,
    pub score: [u8; 2],
    pub hash: u32,
    pub signals: usize,
}

/// Plays a log again. An error says what is wrong with it and at which tick.
pub fn replay(bytes: &[u8]) -> Result<Replay, String> {
    let mut r = Bytes(bytes);
    if r.array() != Some(*MAGIC) {
        return Err("not a match log".into());
    }
    if r.array() != Some(sim_version()) {
        return Err("from another version of the sim".into());
    }
    let short = |at: u32| format!("cut short at tick {at}");
    let size = u8::get(&mut r).ok_or_else(|| short(0))?;
    let config: Config = fixed::Wire::get(&mut Reader { buf: r.take(size as usize).ok_or_else(|| short(0))?, at: 0 });
    let mut sim = Sim::new(config);
    let mut moves = [None; PLAYERS];
    let mut signals = 0;
    let run = |sim: &mut Sim, moves: &[Option<Input>; PLAYERS], to: u32| {
        while sim.tick < to && sim.phase != Phase::Over {
            sim.step(moves);
        }
        if sim.tick == to { Ok(()) } else { Err(format!("over at tick {}, but the log goes on", sim.tick)) }
    };
    let mut at = 0u32;
    loop {
        let mut wait = 0u32;
        for shift in (0..28).step_by(7) {
            let b = u8::get(&mut r).ok_or_else(|| short(at))?;
            wait |= (b as u32 & 127) << shift;
            if b < 128 {
                break;
            }
        }
        at = at.saturating_add(wait);
        if at > TICKS {
            return Err("longer than any match".into());
        }
        let tag = u8::get(&mut r).ok_or_else(|| short(at))?;
        match tag {
            CHECK | END => {
                run(&mut sim, &moves, at)?;
                let hash = u32::get(&mut r).ok_or_else(|| short(at))?;
                if hash != sim.hash() {
                    return Err(format!("differs at tick {at}"));
                }
                if tag == END {
                    let score = r.array().ok_or_else(|| short(at))?;
                    return if score == sim.score { Ok(Replay { ticks: at, score, hash, signals }) } else { Err("the score was changed".into()) };
                }
            }
            SIGNAL => {
                r.take(5).ok_or_else(|| short(at))?;
                signals += 1;
            }
            _ => {
                run(&mut sim, &moves, at.saturating_sub(1))?;
                match tag {
                    0..FREE if (tag as usize) < PLAYERS => {
                        let [x, z, buttons] = r.array().ok_or_else(|| short(at))?;
                        moves[tag as usize] = Some(input(Move { x: x as i8, z: z as i8, buttons }));
                    }
                    FREE..CAPTAIN if ((tag - FREE) as usize) < PLAYERS => moves[(tag - FREE) as usize] = None,
                    CAPTAIN..CHECK if tag - CAPTAIN < 2 => sim.config.captain[(tag - CAPTAIN) as usize] = u8::get(&mut r).ok_or_else(|| short(at))?.min(TEAM as u8),
                    _ => return Err(format!("unknown entry at tick {at}")),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{Rng, SeedableRng, rngs::StdRng};
    use super_sim::{Mode, Skill};

    fn played() -> (Vec<u8>, Sim) {
        let config = Config { seed: 77, mode: Mode::Match, half: 20, mat: [0x7f; 2], skill: Skill::Competent, ..Config::default() };
        let (mut sim, mut log, mut rng) = (Sim::new(config), Log::new(Store(None), &config), StdRng::seed_from_u64(1));
        let mut bytes = Vec::new();
        let mut moves = [None; PLAYERS];
        while sim.phase != Phase::Over {
            if rng.random_ratio(1, 12) {
                let i = rng.random_range(0..PLAYERS);
                moves[i] = rng.random_bool(0.8).then(|| Move { x: rng.random(), z: rng.random(), buttons: rng.random::<u8>() & 7 });
            }
            if sim.tick == 500 {
                sim.config.captain = [2, 7];
            }
            log.step(sim.tick + 1, sim.config.captain, &moves);
            sim.step(&moves.map(|m| m.map(input)));
            log.check(&sim);
            bytes.append(&mut log.buf);
        }
        // `end` hands its bytes to the store, so they are caught here first.
        let (tx, rx) = mpsc::channel();
        log.store = Store(Some(tx));
        log.end(&sim);
        bytes.extend(rx.recv().unwrap().1);
        (bytes, sim)
    }

    #[test]
    fn a_match_played_again_ends_the_same() {
        let (bytes, sim) = played();
        assert_eq!(replay(&bytes), Ok(Replay { ticks: sim.tick, score: sim.score, hash: sim.hash(), signals: 0 }));
    }

    #[test]
    fn a_changed_log_is_refused_and_never_panics() {
        let (bytes, _) = played();
        let mut rng = StdRng::seed_from_u64(2);
        for _ in 0..60 {
            let mut bad = bytes.clone();
            let i = rng.random_range(40..bad.len());
            bad[i] ^= 1 << rng.random_range(0..8);
            let _ = replay(&bad);
            assert!(replay(&bytes[..rng.random_range(0..bytes.len())]).is_err());
        }
        let mut bad = bytes.clone();
        let n = bad.len();
        bad[n - 1] ^= 1;
        assert!(replay(&bad).is_err());
    }
}
