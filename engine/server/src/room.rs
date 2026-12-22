//! One room, one task: a waiting place between matches and the only copy of the truth during one.
use crate::guard::{Line, Reflexes};
use crate::talk::{Ask, Listing, Person, Tell};
use kabaddi_sim::{Config, Input, Match, Phase, SEATS, Seat, Stats, codec};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval};

pub enum Out {
    Say(Tell),
    Play(Arc<[u8]>, u16),
}
pub enum In {
    Join { name: String, out: mpsc::Sender<Out>, seat: tokio::sync::oneshot::Sender<Option<(u8, u64)>> },
    Back { token: String, out: mpsc::Sender<Out>, seat: tokio::sync::oneshot::Sender<Option<(u8, u64)>> },
    Ask(u8, u64, Ask),
    Play(u8, u64, Vec<u8>),
    Gone(u8, u64),
}

struct Guest {
    id: u8,
    /// Tells a returning connection from the one it replaced.
    visit: u64,
    token: String,
    name: String,
    team: u8,
    out: Option<mpsc::Sender<Out>>,
    left: Instant,
    line: Line,
    reflexes: Reflexes,
}
impl Guest {
    fn say(&self, t: Tell) {
        if let Some(o) = &self.out {
            let _ = o.try_send(Out::Say(t));
        }
    }
}

/// How long a dropped player's seat is kept for them. A robot plays it meanwhile.
const KEEP: Duration = Duration::from_secs(45);
const EMPTY: Duration = Duration::from_secs(60);
const SNAPSHOT_EVERY: u32 = 2;

pub struct Room {
    code: String,
    listing: Arc<Mutex<Option<Listing>>>,
    people: Vec<Guest>,
    visits: u64,
    open: bool,
    level: u8,
    raids: u8,
    game: Option<Match>,
}

fn token() -> String {
    format!("{:032x}", rand::random::<u128>())
}
/// The same seven jobs on both sides, so an online match is fair before it starts.
fn stats() -> [Stats; 14] {
    const ROLES: [[u8; 5]; 7] =
        [[78, 69, 77, 77, 64], [67, 75, 70, 68, 78], [73, 70, 73, 74, 71], [68, 77, 68, 68, 77], [75, 67, 75, 75, 66], [67, 76, 70, 70, 77], [71, 72, 71, 71, 72]];
    core::array::from_fn(|i| {
        let [spd, str, rch, agi, tkl] = ROLES[i % 7];
        Stats { spd, str, rch, agi, tkl }
    })
}

impl Room {
    pub fn new(code: String, open: bool, listing: Arc<Mutex<Option<Listing>>>) -> Room {
        Room { code, listing, people: Vec::new(), visits: 0, open, level: 1, raids: 2, game: None }
    }

    pub async fn run(mut self, mut inbox: mpsc::Receiver<In>) {
        let mut clock = interval(Duration::from_nanos(16_666_667));
        clock.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut quiet = Instant::now();
        loop {
            tokio::select! {
                m = inbox.recv() => match m { Some(m) => self.hear(m), None => break },
                _ = clock.tick(), if self.game.is_some() => self.tick(),
                () = tokio::time::sleep(Duration::from_secs(5)), if self.game.is_none() => {}
            }
            self.forget();
            if self.people.iter().any(|p| p.out.is_some()) {
                quiet = Instant::now();
            } else if self.people.is_empty() || quiet.elapsed() > EMPTY {
                break;
            }
        }
        *self.listing.lock().expect("listing") = None;
    }

    fn hear(&mut self, m: In) {
        match m {
            In::Join { name, out, seat } => {
                let free = (0..SEATS as u8).find(|i| self.people.iter().all(|p| p.id != *i));
                let sides = [0, 1].map(|t| self.people.iter().filter(|p| p.team == t).count());
                let Some(id) = free else {
                    let _ = seat.send(None);
                    return;
                };
                self.visits += 1;
                let g = Guest {
                    id,
                    visit: self.visits,
                    token: token(),
                    name,
                    team: u8::from(sides[1] < sides[0]),
                    out: Some(out),
                    left: Instant::now(),
                    line: Line::default(),
                    reflexes: Reflexes::default(),
                };
                g.say(Tell::Token { token: g.token.clone() });
                let _ = seat.send(Some((id, self.visits)));
                self.people.push(g);
                self.welcome(id);
            }
            In::Back { token, out, seat } => {
                self.visits += 1;
                let visit = self.visits;
                let Some(g) = self.people.iter_mut().find(|p| p.token == token) else {
                    let _ = seat.send(None);
                    return;
                };
                (g.out, g.visit, g.line) = (Some(out), visit, Line::default());
                let id = g.id;
                let _ = seat.send(Some((id, visit)));
                self.welcome(id);
            }
            In::Ask(id, visit, ask) => {
                if self.is(id, visit) {
                    self.ask(id, ask);
                }
            }
            In::Play(id, visit, bytes) => {
                if let Some(g) = self.people.iter_mut().find(|p| p.id == id && p.visit == visit)
                    && self.game.is_some()
                {
                    g.line.take(&bytes);
                }
            }
            In::Gone(id, visit) => {
                if let Some(g) = self.people.iter_mut().find(|p| p.id == id && p.visit == visit) {
                    (g.out, g.left) = (None, Instant::now());
                    self.changed();
                }
            }
        }
    }
    fn is(&self, id: u8, visit: u64) -> bool {
        self.people.iter().any(|p| p.id == id && p.visit == visit)
    }
    fn host(&self) -> Option<u8> {
        self.people.iter().find(|p| p.out.is_some()).map(|p| p.id)
    }

    fn ask(&mut self, id: u8, ask: Ask) {
        let host = self.host() == Some(id);
        match ask {
            Ask::Side { team } => {
                let room = self.people.iter().filter(|p| p.team == team & 1).count() < 7;
                if let Some(g) = self.people.iter_mut().find(|p| p.id == id && room) {
                    g.team = team & 1;
                }
            }
            Ask::Set { level, raids, open } if host => {
                self.level = level.unwrap_or(self.level).clamp(1, 4);
                self.raids = raids.unwrap_or(self.raids).clamp(1, 10);
                self.open = open.unwrap_or(self.open);
            }
            Ask::Start if host && self.game.is_none() => self.begin(),
            Ask::Leave => self.people.retain(|p| p.id != id),
            _ => return,
        }
        self.changed();
    }

    fn seats(&self) -> Vec<Seat> {
        let mut n = [0u8; 2];
        self.people
            .iter()
            .filter(|p| p.out.is_some())
            .map(|p| {
                let slot = n[p.team as usize];
                n[p.team as usize] += 1;
                Seat { id: p.id, team: p.team, slot: slot.min(6) }
            })
            .collect()
    }
    fn begin(&mut self) {
        let cfg = Config { seed: rand::random(), per_half: self.raids, first: rand::random::<u8>() & 1, level: [self.level; 2], stats: stats(), ..Config::default() };
        self.game = Some(Match::new(cfg, &self.seats()));
        for id in self
            .people
            .iter_mut()
            .map(|p| {
                p.line = Line::default();
                p.id
            })
            .collect::<Vec<_>>()
        {
            self.show_game(id);
        }
    }
    fn show_game(&self, id: u8) {
        let (Some(m), Some(g)) = (&self.game, self.people.iter().find(|p| p.id == id)) else { return };
        // The seed stays here. With it a page could know what the robots will do.
        let mut w = codec::Writer(Vec::new());
        codec::config(&mut w, &mut Config { seed: 0, ..m.cfg });
        g.say(Tell::Begin { config: w.0, seats: m.seats.iter().map(|s| [s.id, s.team, s.slot]).collect(), me: id });
    }
    fn welcome(&mut self, id: u8) {
        self.changed();
        self.show_game(id);
    }

    /// Someone came, went or changed something: seats, lists and screens all follow from here.
    fn changed(&mut self) {
        let seats = self.seats();
        if let Some(m) = &mut self.game {
            m.set_seats(&seats);
        }
        let host = self.host();
        let here: Vec<Person> = self.people.iter().filter(|p| p.out.is_some()).map(|p| Person { id: p.id, name: p.name.clone(), team: p.team, host: Some(p.id) == host }).collect();
        for g in &self.people {
            g.say(Tell::Room { code: self.code.clone(), me: g.id, people: here.clone(), open: self.open, level: self.level, raids: self.raids, playing: self.game.is_some() });
            if self.game.is_some() {
                g.say(Tell::Seats { seats: seats.iter().map(|s| [s.id, s.team, s.slot]).collect() });
            }
        }
        let name = here.iter().find(|p| p.host).map(|p| p.name.clone());
        *self.listing.lock().expect("listing") =
            name.filter(|_| self.open && here.len() < SEATS).map(|host| Listing { code: self.code.clone(), host, people: here.len(), playing: self.game.is_some() });
    }
    fn forget(&mut self) {
        let n = self.people.len();
        self.people.retain(|p| p.out.as_ref().is_some_and(|o| !o.is_closed()) || p.left.elapsed() < KEEP);
        if self.people.len() != n {
            self.changed();
        }
    }

    fn tick(&mut self) {
        let Some(m) = &mut self.game else { return };
        let mut inputs = [Input { aim: -1, ..Default::default() }; SEATS];
        let mut machines = Vec::new();
        for g in &mut self.people {
            if g.out.is_none() {
                g.line.idle();
                continue;
            }
            let i = g.line.next();
            if m.raider().is_some_and(|r| r.seat == g.id as i8) {
                g.reflexes.watch(m, i.press);
                if g.reflexes.machine() {
                    machines.push(g.id);
                }
            }
            inputs[g.id as usize] = i;
        }
        m.step(&inputs, true);
        if m.tick.is_multiple_of(SNAPSHOT_EVERY) {
            let bytes: Arc<[u8]> = codec::encode(m).into();
            for g in &self.people {
                if let Some(o) = &g.out {
                    let _ = o.try_send(Out::Play(bytes.clone(), g.line.done));
                }
            }
        }
        if m.phase == Phase::Over && m.pt > 7.0 {
            self.game = None;
            for g in &self.people {
                g.say(Tell::End);
            }
            self.changed();
        }
        if !machines.is_empty() {
            for g in self.people.iter().filter(|p| machines.contains(&p.id)) {
                eprintln!("room {}: seat {} plays like a program", self.code, g.id);
                g.say(Tell::No { say: "That was too quick for a person." });
            }
            self.people.retain(|p| !machines.contains(&p.id));
            self.changed();
        }
    }
}
