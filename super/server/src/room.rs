//! One room, one task: the waiting place between matches and the only copy of the truth during one.
use crate::frame::{EVERY, Follower, Teller, head};
use crate::image::Own;
use crate::line::Line;
use crate::log::{Log, Store, input};
use crate::talk::{Ask, FRAME, Move, Moves, No, Person as Shown, SWAP, TOUCH, Tell, WATCH};
use crate::watch::{Reflex, What};
use crate::wire::Bits;
use axum::body::Bytes;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use super_sim::world::{PLAYERS, Sim, TEAM};
use super_sim::{Config, Difficulty, EventKind, Mode, Phase, Skill};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep_until, timeout};

pub const HALVES: [u8; 3] = [2, 3, 5];
/// How late people who only watch see a match.
pub const LATE_SECONDS: u32 = 3;
/// How long the place of somebody who dropped is kept for him.
pub const SEAT_SECONDS: u64 = 60;
const EMPTY: Duration = Duration::from_secs(SEAT_SECONDS);
const PEOPLE: usize = 30;
const TICK: Duration = Duration::from_nanos(16_666_667);
/// Too far behind to catch up without a rush.
const HICCUP: Duration = Duration::from_millis(250);
/// Ticks without a touch of the controls before the robots take over.
const IDLE: u32 = 45 * 60;
const QUICK_SECONDS: u8 = 15;
/// Places in the order they are given out: the best raiders first.
const PLACES: [u8; TEAM] = [3, 1, 5, 4, 2, 0, 6];

pub type Out = mpsc::Sender<Bytes>;
pub type Seat = Result<(u8, u64), No>;

pub enum In {
    Join { name: String, side: u8, out: Out, seat: oneshot::Sender<Seat> },
    Back { token: String, out: Out, seat: oneshot::Sender<Seat> },
    Ask(u8, u64, Ask),
    Moves(u8, u64, Moves),
    Gone(u8, u64),
}

/// What the lobby knows about a room without asking it.
#[derive(Clone, Copy, Default)]
pub struct Card {
    pub open: bool,
    pub free: [u8; 2],
    pub people: u8,
    pub playing: bool,
}

/// How well the server keeps time, over all rooms since it began.
#[derive(Default)]
pub struct Pulse {
    pub beats: AtomicU64,
    /// Beats that came more than half a tick late.
    pub late: AtomicU64,
}

struct Person {
    id: u8,
    /// Tells a returning connection from the one it replaced.
    visit: u64,
    token: String,
    name: String,
    side: u8,
    slot: u8,
    ready: bool,
    out: Option<Out>,
    left: Instant,
    line: Line,
    /// The man he took over, or his own, and whether he moves him now.
    man: usize,
    drives: bool,
    swap: bool,
    held: u8,
    still: u32,
    away: bool,
    /// Has every frame so far, so the next one can be told as a difference.
    synced: bool,
    /// The man he began this match with.
    first: Option<usize>,
    /// What he was last told about the man he drives.
    own: Option<(usize, Own)>,
    dodges: Reflex,
    touches: Reflex,
}

impl Person {
    fn plays(&self) -> bool {
        self.side < WATCH
    }
    fn here(&self) -> bool {
        self.out.is_some()
    }
    fn home(&self) -> usize {
        self.side as usize * TEAM + self.slot as usize
    }
    fn say(&self, b: Bytes) -> bool {
        self.out.as_ref().is_some_and(|o| o.try_send(b).is_ok())
    }
}

struct Game {
    sim: Sim,
    teller: Teller,
    log: Log,
    raid: u8,
    last_raider: [usize; 2],
}

enum Late {
    Frame(Vec<u8>),
    Word(Bytes),
}

pub struct Room {
    code: String,
    card: Arc<Mutex<Card>>,
    store: Store,
    pulse: Arc<Pulse>,
    /// Length of a half in seconds when a test wants short ones.
    half: Option<u16>,
    people: Vec<Person>,
    visits: u64,
    host: u8,
    open: bool,
    quick: bool,
    level: u8,
    minutes: u8,
    starts: Option<Instant>,
    game: Option<Game>,
    beat: u64,
    late: VecDeque<(u64, Late)>,
    follower: Follower,
}

pub fn token() -> String {
    format!("{:032x}", rand::random::<u128>())
}

impl Room {
    pub fn new(code: String, open: bool, quick: bool, card: Arc<Mutex<Card>>, store: Store, pulse: Arc<Pulse>, half: Option<u16>) -> Room {
        Room {
            code,
            card,
            store,
            pulse,
            half,
            people: Vec::new(),
            visits: 0,
            host: 0,
            open,
            quick,
            level: 0,
            minutes: HALVES[0],
            starts: None,
            game: None,
            beat: 0,
            late: VecDeque::new(),
            follower: Follower::default(),
        }
    }

    pub async fn run(mut self, mut inbox: mpsc::Receiver<In>) {
        let mut next = Instant::now();
        let mut quiet = Instant::now();
        loop {
            if self.game.is_some() || !self.late.is_empty() {
                // Inputs only count at the next tick, so nothing is gained by waking for each.
                sleep_until(next).await;
                self.pulse.beats.fetch_add(1, Relaxed);
                self.pulse.late.fetch_add((next.elapsed() > TICK / 2) as u64, Relaxed);
                while let Ok(m) = inbox.try_recv() {
                    self.hear(m);
                }
                self.beat();
                next += TICK;
                if next.elapsed() > HICCUP {
                    next = Instant::now();
                }
            } else {
                match timeout(Duration::from_secs(1), inbox.recv()).await {
                    Ok(Some(m)) => self.hear(m),
                    Ok(None) => break,
                    Err(_) => {}
                }
                next = Instant::now();
            }
            self.forget();
            if self.starts.is_some_and(|t| t <= Instant::now()) {
                self.begin();
            }
            if self.people.iter().any(Person::here) {
                quiet = Instant::now();
            } else if self.people.is_empty() || quiet.elapsed() > EMPTY {
                break;
            }
        }
    }

    fn hear(&mut self, m: In) {
        match m {
            In::Join { name, side, out, seat } => {
                let _ = seat.send(self.join(name, side, out));
            }
            In::Back { token, out, seat } => {
                let _ = seat.send(self.back(&token, out));
            }
            In::Ask(id, visit, ask) => {
                if let Some(i) = self.find(id, visit)
                    && let Err(why) = self.ask(i, ask)
                {
                    self.people[i].say(Tell::from(why).encode().into());
                }
            }
            In::Moves(id, visit, moves) => {
                if let (Some(i), Some(g)) = (self.find(id, visit), &self.game) {
                    self.people[i].line.take(&moves, g.sim.tick + 1);
                }
            }
            In::Gone(id, visit) => {
                if let Some(i) = self.find(id, visit) {
                    let p = &mut self.people[i];
                    (p.out, p.left, p.line, p.synced) = (None, Instant::now(), Line::default(), false);
                    self.changed();
                }
            }
        }
    }
    fn find(&self, id: u8, visit: u64) -> Option<usize> {
        self.people.iter().position(|p| p.id == id && p.visit == visit)
    }

    fn at(&self, side: u8, slot: u8) -> Option<usize> {
        self.people.iter().position(|p| p.plays() && p.side == side && p.slot == slot)
    }
    fn free(&self, side: u8) -> impl Iterator<Item = u8> {
        PLACES.into_iter().filter(move |&slot| self.at(side, slot).is_none())
    }
    fn place(&self, side: u8) -> Result<(u8, u8), No> {
        let emptier = self.free(1).count() > self.free(0).count();
        match side {
            0 | 1 => self.free(side).next().map(|slot| (side, slot)).ok_or(No::Full),
            WATCH => Ok((WATCH, 0)),
            _ => Ok([emptier as u8, !emptier as u8].into_iter().find_map(|s| self.free(s).next().map(|slot| (s, slot))).unwrap_or((WATCH, 0))),
        }
    }

    fn join(&mut self, name: String, side: u8, out: Out) -> Seat {
        let id = (0..PEOPLE as u8).find(|i| self.people.iter().all(|p| p.id != *i)).ok_or(No::Full)?;
        let (side, slot) = self.place(side)?;
        self.visits += 1;
        let p = Person {
            id,
            visit: self.visits,
            token: token(),
            name,
            side,
            slot,
            ready: false,
            out: Some(out),
            left: Instant::now(),
            line: Line::default(),
            man: 0,
            drives: false,
            swap: false,
            held: 0,
            still: 0,
            away: false,
            synced: false,
            first: None,
            own: None,
            dodges: Reflex::new(What::Dodge),
            touches: Reflex::new(What::Touch),
        };
        self.people.push(p);
        self.settle(self.people.len() - 1);
        Ok((id, self.visits))
    }

    fn back(&mut self, token: &str, out: Out) -> Seat {
        let i = self.people.iter().position(|p| p.token == token).ok_or(No::NoRoom)?;
        self.visits += 1;
        let p = &mut self.people[i];
        if p.here() {
            p.say(Tell::from(No::Elsewhere).encode().into());
        }
        (p.out, p.visit, p.line) = (Some(out), self.visits, Line::default());
        let seat = (p.id, p.visit);
        self.settle(i);
        Ok(seat)
    }

    /// Somebody has just sat down, or come back.
    fn settle(&mut self, i: usize) {
        let p = &mut self.people[i];
        (p.man, p.synced, p.own, p.still, p.away) = (if p.plays() { p.home() } else { 0 }, false, None, 0, false);
        p.say(Tell::Welcome { me: p.id, code: self.code.clone(), token: p.token.clone() }.encode().into());
        self.changed();
    }

    fn ask(&mut self, i: usize, ask: Ask) -> Result<(), No> {
        let me = self.people[i].id;
        let host = self.host == me;
        let playing = self.game.is_some();
        match ask {
            Ask::Leave {} => {
                self.people.remove(i);
            }
            Ask::Sit { side, slot } => {
                if side < WATCH && (slot as usize >= TEAM || self.at(side, slot).is_some_and(|j| j != i)) {
                    return Err(No::Taken);
                }
                // Nobody leaves a man who is out for one who is not.
                let p = &self.people[i];
                if playing && side < WATCH && (p.plays() || p.first.is_some_and(|m| m != side as usize * TEAM + slot as usize)) {
                    return Err(No::Playing);
                }
                self.put(i, side, slot);
            }
            Ask::Ready { on } => {
                self.people[i].ready = on;
                self.count_down();
            }
            Ask::Start {} | Ask::Place { .. } | Ask::Set { .. } if !host => return Err(No::NotHost),
            Ask::Start {} | Ask::Place { .. } | Ask::Set { .. } if playing => return Err(No::Playing),
            Ask::Start {} => {
                if self.people.iter().any(|p| p.plays() && p.here() && !p.ready && p.id != me) {
                    return Err(No::NotReady);
                }
                self.begin();
            }
            Ask::Place { who, side, slot } => {
                let j = self.people.iter().position(|p| p.id == who).ok_or(No::Taken)?;
                if side < WATCH && slot as usize >= TEAM {
                    return Err(No::Taken);
                }
                if let Some(k) = self.at(side, slot).filter(|&k| k != j) {
                    let (side, slot) = (self.people[j].side, self.people[j].slot);
                    self.put(k, side, slot);
                }
                self.put(j, side, slot);
            }
            Ask::Set { level, minutes, open } => {
                self.level = level.min(Difficulty::ALL.len() as u8 - 1);
                self.minutes = if HALVES.contains(&minutes) { minutes } else { self.minutes };
                self.open = open;
            }
            _ => return Ok(()),
        }
        self.changed();
        Ok(())
    }
    fn put(&mut self, i: usize, side: u8, slot: u8) {
        let p = &mut self.people[i];
        (p.side, p.slot, p.ready, p.synced, p.own) = (side.min(WATCH), if side < WATCH { slot } else { 0 }, false, false, None);
        p.man = if p.plays() { p.home() } else { 0 };
    }

    /// A quick match starts by itself: at once when everybody is ready, soon after the first one is.
    fn count_down(&mut self) {
        if !self.quick || self.game.is_some() {
            return;
        }
        let mut seated = self.people.iter().filter(|p| p.plays() && p.here()).peekable();
        let (some, all) = (seated.peek().is_some(), seated.clone().all(|p| p.ready));
        self.starts = match seated.any(|p| p.ready) {
            true if some && all => Some(Instant::now()),
            true => self.starts.or(Some(Instant::now() + Duration::from_secs(QUICK_SECONDS as u64))),
            false => None,
        };
    }

    fn begin(&mut self) {
        self.starts = None;
        let last = [PLACES[TEAM - 1] as usize; 2];
        let config = Config {
            seed: rand::random(),
            difficulty: Difficulty::from_code(self.level),
            skill: Skill::from_code(self.level + 1),
            mode: Mode::Match,
            mat: [0x7f; 2],
            side: rand::random::<u8>() & 1,
            raider_slot: PLACES[0],
            half: self.half.unwrap_or(self.minutes as u16 * 60),
            captain: [0, 1].map(|s| next_raider(&self.people, s, 0x7f, last[s])),
            ..Config::default()
        };
        self.game = Some(Game { log: Log::new(self.store.clone(), &config), sim: Sim::new(config), teller: Teller::default(), raid: 0, last_raider: last });
        for p in &mut self.people {
            (p.line, p.synced, p.still, p.away, p.held, p.own, p.first) = (Line::default(), !p.plays() && p.synced, 0, false, 0, None, None);
            (p.dodges, p.touches) = (Reflex::new(What::Dodge), Reflex::new(What::Touch));
        }
        self.changed();
    }

    /// Somebody came, went or changed something: lists and screens all follow from here.
    fn changed(&mut self) {
        if !self.people.iter().any(|p| p.id == self.host && p.here())
            && let Some(p) = self.people.iter().find(|p| p.here())
        {
            self.host = p.id;
        }
        self.count_down();
        let people = self.people.iter().map(|p| Shown { id: p.id, name: p.name.clone(), side: p.side, slot: p.slot, ready: p.ready, here: p.here(), away: p.away }).collect();
        let starts = self.starts.map_or(0, |t| (t.saturating_duration_since(Instant::now()).as_secs_f32().ceil() as u8).max(1));
        let (level, minutes, playing) = (self.level, self.minutes, self.game.is_some());
        let room: Bytes = Tell::Room { host: self.host, open: self.open, quick: self.quick, playing, level, minutes, starts, people }.encode().into();
        for p in &self.people {
            p.say(room.clone());
        }
        let free = [0, 1].map(|s| self.free(s).count() as u8);
        *self.card.lock().expect("card") = Card { open: self.open, free, people: self.people.len() as u8, playing };
    }

    fn forget(&mut self) {
        let n = self.people.len();
        self.people.retain(|p| p.here() || p.left.elapsed() < Duration::from_secs(SEAT_SECONDS));
        if self.people.len() != n {
            self.changed();
        }
    }

    /// One sixtieth of a second.
    fn beat(&mut self) {
        self.beat += 1;
        if self.game.is_some() {
            self.play();
        }
        while self.late.front().is_some_and(|l| l.0 <= self.beat) {
            let Some((_, l)) = self.late.pop_front() else { break };
            self.show_late(l);
        }
    }

    fn play(&mut self) {
        let Some(g) = &mut self.game else { return };
        let (moves, moved) = steer(&mut self.people, g);
        let sim = &mut g.sim;
        for s in 0..2 {
            sim.config.captain[s] = next_raider(&self.people, s, sim.mat(s), g.last_raider[s]);
        }
        g.log.step(sim.tick + 1, sim.config.captain, &moves);
        sim.step(&moves.map(|m| m.map(input)));
        g.log.check(sim);
        g.teller.see(sim);
        let over = sim.phase == Phase::Over;
        // A tackle is told at once: whoever has to answer it needs every tick.
        let urgent = sim.events[..sim.event_count].iter().any(|e| e.kind == EventKind::Telegraph);
        if over || urgent || sim.tick.is_multiple_of(EVERY) {
            let first = !g.teller.started();
            let shared = g.teller.tell(&sim.w);
            show(&mut self.people, g, &shared, first);
            self.late.push_back((self.beat + (LATE_SECONDS * 60) as u64, Late::Frame(shared)));
        }
        if over {
            g.log.end(&g.sim);
            let [score0, score1] = g.sim.score;
            let end: Bytes = Tell::End { score0, score1, hash: g.sim.hash(), record: g.log.id.clone() }.encode().into();
            self.people.iter_mut().for_each(|p| p.ready = false);
            self.people.iter().filter(|p| p.plays()).for_each(|p| _ = p.say(end.clone()));
            self.late.push_back((self.beat + (LATE_SECONDS * 60) as u64, Late::Word(end)));
            self.game = None;
        }
        if over || moved {
            self.changed();
        }
    }

    fn show_late(&mut self, l: Late) {
        match l {
            Late::Frame(shared) => {
                if self.follower.follow(&shared).is_none() {
                    return;
                }
                let framed = |shared: &[u8]| Bytes::from([&[FRAME, 0, 0][..], shared].concat());
                let next = framed(&shared);
                let mut whole = None;
                for p in self.people.iter_mut().filter(|p| !p.plays() && p.here()) {
                    let b = if p.synced { next.clone() } else { whole.get_or_insert_with(|| framed(&self.follower.whole().unwrap_or_default())).clone() };
                    p.synced = p.say(b);
                }
            }
            Late::Word(b) => self.people.iter().filter(|p| !p.plays()).for_each(|p| _ = p.say(b.clone())),
        }
    }
}

/// Turns what everybody holds down into the moves of this tick. Also says whether somebody fell asleep or woke up.
fn steer(people: &mut [Person], g: &mut Game) -> ([Option<Move>; PLAYERS], bool) {
    let (sim, log) = (&mut g.sim, &mut g.log);
    let tick = sim.tick + 1;
    let raider = sim.raider as usize;
    let fresh = g.raid != sim.raid_no;
    if fresh {
        g.raid = sim.raid_no;
        g.last_raider[sim.raiding as usize] = raider % TEAM;
    }
    let result = sim.phase == Phase::Result;
    let mut moves = [None; PLAYERS];
    let mut moved = false;
    let mut swaps = Vec::new();
    for (i, p) in people.iter_mut().enumerate().filter(|(_, p)| p.plays()) {
        if fresh {
            p.man = p.home();
        }
        p.first.get_or_insert(p.home());
        let m = p.line.play(tick);
        let pressed = m.buttons & !p.held;
        p.held = m.buttons;
        p.still = if m == Move::default() { p.still + p.drives as u32 } else { 0 };
        let away = p.still > IDLE;
        moved |= away != p.away;
        p.away = away;
        p.drives = p.here() && !p.away && if p.side == sim.raiding { p.home() == raider } else { sim.p[p.man].active() };
        if result && p.here() && !p.away {
            // The break ends early once everybody has pressed on, also those who are out.
            moves[p.home()] = Some(m);
            continue;
        }
        if !p.drives {
            continue;
        }
        moves[p.man] = Some(m);
        if pressed & SWAP != 0 && !p.swap {
            swaps.push(i);
        }
        p.swap = m.buttons & SWAP != 0;
        let signals = watch(p, sim, pressed, tick);
        for s in signals.into_iter().flatten() {
            println!("signal match={} seat={} {s}", log.id, p.home());
            log.signal(tick, p.home() as u8, s);
        }
    }
    for i in swaps {
        let p = &mut people[i];
        if let Some(to) = relief(sim, p).filter(|&to| moves[to].is_none()) {
            moves[to] = moves[p.man].take();
            p.man = to;
        }
    }
    (moves, moved)
}

/// The best placed robot to take over from his man.
fn relief(sim: &Sim, p: &Person) -> Option<usize> {
    if sim.phase != Phase::Raid || !p.drives {
        return None;
    }
    sim.relief(p.side, p.man as i8).map(|i| i as usize)
}

/// The people of a side raid in turn, 1 + the slot of the next. A side without any sends whoever the sim picks.
fn next_raider(people: &[Person], side: usize, mat: u8, last: usize) -> u8 {
    let rank = |slot: usize| PLACES.iter().position(|&s| s as usize == slot).unwrap_or(0);
    let turn = |p: &&Person| (rank(p.slot as usize) + TEAM - rank(last) - 1) % TEAM;
    people.iter().filter(|p| p.side as usize == side && p.here() && !p.away && mat >> p.slot & 1 == 1).min_by_key(turn).map_or(0, |p| p.slot + 1)
}

fn watch(p: &mut Person, sim: &Sim, pressed: u8, tick: u32) -> [Option<crate::watch::Signal>; 2] {
    use crate::talk::DODGE;
    let raids = p.man == sim.raider as usize;
    if raids && sim.events[..sim.event_count].iter().any(|e| e.kind == EventKind::Telegraph) {
        p.dodges.show(tick);
    }
    let chance = if raids { sim.mark_now() >= 0 } else { sim.hold_odds(p.man) >= 0.6 };
    if chance {
        p.touches.show(tick);
    } else {
        p.touches.hide();
    }
    [(DODGE, &mut p.dodges), (TOUCH, &mut p.touches)].map(|(b, r)| if pressed & b != 0 { r.press(tick) } else { None })
}

/// Sends everybody who plays his frame.
fn show(people: &mut [Person], g: &Game, shared: &[u8], first: bool) {
    let mut whole = None;
    for p in people.iter_mut().filter(|p| p.plays() && p.here()) {
        let man = p.drives.then_some(p.man);
        let start = first || !p.synced;
        let mut b = Bits::after(head(man, relief(&g.sim, p), p.line.margin(g.sim.tick)));
        if let Some(man) = man {
            let was = p.own.take().filter(|o| !start && o.0 == man).map(|o| o.1);
            p.own = Some((man, g.teller.own(was, man, &mut b)));
            b.close();
        } else {
            p.own = None;
        }
        let mut out = b.out;
        out.extend(if first || p.synced { shared } else { whole.get_or_insert_with(|| g.teller.whole()) });
        p.synced = p.say(out.into());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::talk::{DODGE, Moves};

    fn room(sides: &[u8]) -> (Room, Vec<mpsc::Receiver<Bytes>>) {
        let mut r = Room::new("TEST".into(), true, false, Arc::default(), Store::new(None), Arc::default(), Some(60));
        let mail = sides
            .iter()
            .map(|&side| {
                let (tx, rx) = mpsc::channel(1 << 16);
                r.join("P".into(), side, tx).unwrap();
                rx
            })
            .collect();
        (r, mail)
    }
    fn hold(r: &mut Room, m: Move) {
        let Some(tick) = r.game.as_ref().map(|g| g.sim.tick + 1) else { return };
        r.people.iter_mut().for_each(|p| p.line.take(&Moves::new(tick, &[m]), tick));
    }
    const PUSH: Move = Move { x: 90, z: 20, buttons: 0 };

    #[test]
    fn the_people_of_a_side_raid_in_turn() {
        let (mut r, _mail) = room(&[0, 0, 0]);
        r.begin();
        let mut raids = Vec::new();
        let mut seen = 0;
        while let Some(g) = &r.game {
            let sim = &g.sim;
            if sim.raid_no != seen {
                seen = sim.raid_no;
                if sim.raiding == 0 && [3, 1, 5].iter().any(|s| sim.mat(0) >> s & 1 == 1) {
                    raids.push(sim.raider);
                }
            }
            hold(&mut r, PUSH);
            r.beat();
        }
        assert!(raids.len() > 2 && raids.iter().all(|s| [3, 1, 5].contains(s)), "{raids:?}");
        assert!([3, 1, 5].iter().all(|s| raids.contains(s)), "{raids:?}");
    }

    #[test]
    fn robots_play_for_somebody_asleep_until_he_stirs() {
        let (mut r, _mail) = room(&[1]);
        r.begin();
        while !r.people[0].away {
            r.beat();
            assert!(r.game.is_some(), "nobody noticed");
        }
        r.beat();
        let man = r.people[0].home();
        assert!(!r.game.as_ref().unwrap().sim.p[man].human);
        hold(&mut r, Move { buttons: DODGE, ..Move::default() });
        r.beat();
        assert!(!r.people[0].away);
    }

    #[test]
    fn nobody_changes_men_during_a_match() {
        let (mut r, _mail) = room(&[0, WATCH]);
        r.begin();
        r.beat();
        assert_eq!(r.ask(0, Ask::Sit { side: 0, slot: 6 }), Err(No::Playing));
        assert_eq!(r.ask(0, Ask::Sit { side: WATCH, slot: 0 }), Ok(()));
        assert_eq!(r.ask(0, Ask::Sit { side: 1, slot: 6 }), Err(No::Playing));
        assert_eq!(r.ask(0, Ask::Sit { side: 0, slot: 3 }), Ok(()));
        assert_eq!(r.ask(1, Ask::Sit { side: 1, slot: 6 }), Ok(()));
    }

    #[test]
    fn who_watches_is_told_nothing_for_three_seconds() {
        let (mut r, mut mail) = room(&[0, WATCH]);
        r.begin();
        let frames = |rx: &mut mpsc::Receiver<Bytes>| std::iter::from_fn(|| rx.try_recv().ok()).filter(|b| b[0] == FRAME).count();
        (0..LATE_SECONDS * 60).for_each(|_| r.beat());
        assert_eq!((frames(&mut mail[0]) > 80, frames(&mut mail[1])), (true, 0));
        (0..60).for_each(|_| r.beat());
        assert!(frames(&mut mail[1]) >= 28);
    }

    #[test]
    fn a_swap_goes_to_a_robot_and_ends_with_the_raid() {
        let (mut r, _mail) = room(&[1, 1, 1]);
        r.begin();
        let mut swapped = 0;
        for n in 0..6000 {
            hold(&mut r, Move { buttons: if n % 120 < 4 { SWAP } else { 0 }, ..PUSH });
            r.beat();
            let Some(g) = &r.game else { break };
            let men: Vec<usize> = r.people.iter().filter(|p| p.drives).map(|p| p.man).collect();
            assert!(men.iter().enumerate().all(|(i, m)| !men[..i].contains(m)), "two people in one man");
            swapped += r.people.iter().any(|p| p.man != p.home()) as u32;
            if g.sim.phase == Phase::Intro && g.sim.phase_t > 0.1 {
                assert!(r.people.iter().all(|p| p.man == p.home()));
            }
        }
        assert!(swapped > 100);
    }
}
