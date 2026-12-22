use crate::math::V;
use crate::tuning as t;

/// Enums cross to JavaScript as numbers. `NAMES` is exported with them, so neither side keeps its own list.
macro_rules! wire_enum {
    ($(#[$m:meta])* $name:ident { $($v:ident = $s:literal),* $(,)? }) => {
        $(#[$m])*
        #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
        #[repr(u8)]
        pub enum $name { #[default] $($v),* }
        impl $name {
            pub const ALL: &'static [$name] = &[$($name::$v),*];
            pub const NAMES: &'static [&'static str] = &[$($s),*];
            pub fn from_u8(v: u8) -> $name { *Self::ALL.get(v as usize).unwrap_or(&Self::ALL[0]) }
        }
    };
}

wire_enum!(Phase { Intro = "intro", Set = "set", Raid = "raid", Result = "result", Half = "half", Over = "over" });
wire_enum!(
    /// What a player's body is doing.
    St { Move = "move", Tag = "tag", Kick = "kick", Dodge = "dodge", Held = "held", Stumble = "stumble", Hop = "hop",
        Tackle = "tackle", Hold = "hold", Down = "down", Cheer = "cheer", Sad = "sad" }
);
wire_enum!(Kind { None = "", Duck = "duck", Jump = "jump", Side = "side", Ankle = "ankle", Thigh = "thigh", Waist = "waist",
    Dive = "dive", Push = "push", Chain = "chain", Torn = "torn", End = "end" });
wire_enum!(Ev { None = "", Set = "set", Whistle = "whistle", Swing = "swing", Touch = "touch", Whiff = "whiff", Dodge = "dodge",
    Evade = "evade", Tackle = "tackle", Grab = "grab", Shove = "shove", Break = "break", Call = "call", Switch = "switch",
    Baulk = "baulk", Bonus = "bonus", Result = "result", Half = "half", Golden = "golden", Over = "over" });
wire_enum!(How { None = "", Home = "home", Empty = "empty", DoOrDie = "doordie", Tackled = "tackled", Out = "out", Time = "time", Baulk = "baulk" });
wire_enum!(Big { None = "", SuperRaid = "SUPER RAID", SuperTackle = "SUPER TACKLE", AllOut = "ALL OUT" });
wire_enum!(Drill { None = "", Raid = "raid", Defend = "defend" });

pub mod btn {
    pub const A: u8 = 1;
    pub const B: u8 = 2;
    pub const C: u8 = 4;
    pub const D: u8 = 8;
}

/// All a person can ever send: a stick, the buttons that went down, and who they point at.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Input {
    pub stick: V,
    pub press: u8,
    pub aim: i8,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub spd: u8,
    pub str: u8,
    pub rch: u8,
    pub agi: u8,
    pub tkl: u8,
}
pub fn skill(v: u8) -> f32 {
    1.0 + (f32::from(v) - 70.0) * 0.006
}

/// A robot's memory. Never leaves the machine that runs the match.
#[derive(Clone, Copy, Debug, Default)]
pub struct Mind {
    pub mode: Mode,
    pub t: f32,
    pub tz: f32,
    pub seen: i8,
    pub seen_at: f32,
    pub go: bool,
    pub wants_bonus: bool,
    pub stay: f32,
    pub wait: f32,
    pub mark: i8,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mode {
    #[default]
    Fresh,
    Enter,
    Probe,
    Strike,
    Home,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Player {
    pub id: u8,
    pub team: u8,
    pub slot: u8,
    pub stats: Stats,
    pub pos: V,
    pub vel: V,
    pub yaw: f32,
    pub st: St,
    pub t: f32,
    pub kind: Kind,
    pub target: i8,
    pub dir: V,
    pub wind: f32,
    pub cool: f32,
    pub boost: f32,
    pub call: f32,
    pub hit: u8,
    pub out: bool,
    pub order: u32,
    pub form: u8,
    pub grip: f32,
    pub ang: f32,
    pub touched: bool,
    /// Seat of the person playing him, or -1 for a robot.
    pub seat: i8,
    pub pressed: u32,
    pub input: Input,
    pub mind: Mind,
}
impl Player {
    pub fn set(&mut self, st: St, kind: Kind) {
        self.st = st;
        self.kind = kind;
        self.t = 0.0;
        self.hit = 0;
    }
    pub fn robot(&self) -> bool {
        self.seat < 0
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Event {
    pub id: u16,
    pub kind: Ev,
    pub p: i8,
    pub q: i8,
    pub k: Kind,
    pub n: u8,
    pub at: V,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Outcome {
    pub how: How,
    pub team: i8,
    pub pts: [u8; 2],
    pub touches: u8,
    pub bonus: bool,
    pub big: Big,
    pub star: i8,
    pub loser: i8,
    pub dragged: bool,
    pub all_out: i8,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Tally {
    pub touch: u8,
    pub bonus: u8,
    pub tackle: u8,
    pub super_raid: u8,
    pub super_tackle: u8,
    pub all_out: u8,
    pub raids: u8,
    pub success: u8,
}

#[derive(Clone, Copy, Debug)]
pub struct Config {
    pub seed: u32,
    pub per_half: u8,
    pub raid_time: f32,
    /// First to this many points wins. 0 plays the full distance.
    pub target: u8,
    pub golden: bool,
    pub drill: Drill,
    pub first: u8,
    pub level: [u8; 2],
    pub on: [u8; 2],
    pub stats: [Stats; 14],
}
impl Default for Config {
    fn default() -> Self {
        let s = Stats { spd: 70, str: 70, rch: 70, agi: 70, tkl: 70 };
        Config { seed: 1, per_half: 5, raid_time: 30.0, target: 0, golden: true, drill: Drill::None, first: 0, level: [2, 2], on: [7, 7], stats: [s; 14] }
    }
}

/// A person at the match. `slot` is the place on the team they like to play.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Seat {
    pub id: u8,
    pub team: u8,
    pub slot: u8,
}
pub const SEATS: usize = 14;
pub const EVENTS: usize = 16;

#[derive(Clone, Debug)]
pub struct Match {
    pub cfg: Config,
    pub seed: u32,
    pub tick: u32,
    pub phase: Phase,
    pub pt: f32,
    pub half: u8,
    pub raid: u8,
    pub score: [u8; 2],
    pub empty: [u8; 2],
    pub att: u8,
    pub raider: i8,
    pub left: f32,
    pub baulk: bool,
    pub bonus: bool,
    pub touches: Vec<u8>,
    pub lobby: bool,
    pub do_or_die: bool,
    pub start_def: u8,
    pub tug: f32,
    pub hold_t: f32,
    pub slow: f32,
    pub slow_t: f32,
    pub turn: [u8; 2],
    pub golden: u8,
    pub order: u32,
    pub call_cool: [f32; 2],
    pub chant: f32,
    pub winner: i8,
    pub res: Outcome,
    pub stats: [Tally; 2],
    pub seats: Vec<Seat>,
    pub players: [Player; 14],
    pub events: Vec<Event>,
    pub event_id: u16,
}

impl Match {
    pub fn rnd(&mut self) -> f32 {
        self.seed = self.seed.wrapping_add(0x6d2b_79f5);
        let mut v = (self.seed ^ (self.seed >> 15)).wrapping_mul(self.seed | 1);
        v ^= v.wrapping_add((v ^ (v >> 7)).wrapping_mul(v | 61));
        ((v ^ (v >> 14)) >> 8) as f32 / 16_777_216.0
    }
    pub fn emit(&mut self, kind: Ev, p: i8, q: i8, k: Kind, n: u8, at: V) {
        self.event_id = self.event_id.wrapping_add(1);
        if self.events.len() == EVENTS {
            self.events.remove(0);
        }
        self.events.push(Event { id: self.event_id, kind, p, q, k, n, at });
    }
    pub fn raider(&self) -> Option<&Player> {
        self.players.get(usize::try_from(self.raider).ok()?)
    }
    pub fn on_court(&self, team: u8) -> impl Iterator<Item = &Player> {
        self.players.iter().filter(move |p| p.team == team && !p.out)
    }
    pub fn count(&self, team: u8) -> usize {
        self.on_court(team).count()
    }
    pub fn defenders(&self) -> impl Iterator<Item = &Player> {
        self.on_court(1 - self.att)
    }
    pub fn holders(&self) -> impl Iterator<Item = &Player> {
        self.players.iter().filter(|p| p.st == St::Hold)
    }
    pub fn seat_player(&self, seat: u8) -> Option<usize> {
        self.players.iter().position(|p| p.seat == seat as i8)
    }
    /// Joined hands, as pairs of player ids.
    pub fn link_pairs(&self) -> impl Iterator<Item = (usize, usize)> + '_ {
        let team = 1 - self.att;
        let at = move |f: u8| self.on_court(team).find(|p| p.form == f && p.st == St::Move).map(|p| p.id as usize);
        t::links(self.count(team)).iter().filter_map(move |&(i, j)| {
            let (a, b) = (at(i)?, at(j)?);
            let d = self.players[a].pos.dist(self.players[b].pos);
            (d > 0.55 && d < 1.85).then_some((a, b))
        })
    }
}
pub fn side(team: u8) -> f32 {
    if team == 0 { -1.0 } else { 1.0 }
}
