use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::wire::{Reader, Wire, Writer, checksum, wire};

pub const PLAYERS: usize = 14;
pub const TEAM: usize = 7;
pub const MAX_EVENTS: usize = 40;
pub const MEMORY: usize = 24;
pub const NOBODY: i8 = -1;

wire! {
    pub struct Brain {
        pub plan: Plan,
        pub plan_t: f32,
        pub delay: f32,
        pub nerve: f32,
        pub angle: f32,
        pub post: V2,
        pub place: V2,
        pub row: f32,
        pub settled: bool,
        pub stick: V2,
        pub spot: V2,
        pub aim: V2,
        pub cancel_at: f32,
        pub press: bool,
        pub decided: bool,
    }

    pub struct Pilot {
        pub want: u8,
        pub tap_t: f32,
        pub press_t: f32,
        pub hold_for: f32,
        pub watch: i8,
        pub respond: bool,
        pub evade_at: f32,
        pub weave: f32,
        pub home: bool,
        pub bait_t: f32,
        pub glance_t: f32,
        pub near_t: f32,
        pub thumb: V2,
        pub prey: i8,
    }

    pub struct Player {
        pub id: u8,
        pub side: u8,
        pub slot: u8,
        pub temper: Temper,
        pub raider: bool,
        pub human: bool,
        pub on_mat: bool,
        pub touched: bool,
        pub pos: V2,
        pub y: f32,
        pub vel: V2,
        pub vy: f32,
        pub yaw: f32,
        pub act: Act,
        pub act_t: f32,
        pub act_span: f32,
        pub act_hit: f32,
        pub dir: V2,
        pub target: i8,
        pub limb: Limb,
        pub tackle: TackleKind,
        pub evade: EvadeKind,
        pub charge: f32,
        pub tug_t: f32,
        pub aura: f32,
        pub awake_t: f32,
        pub intent: f32,
        pub stamina: f32,
        pub poise: f32,
        pub drift: V2,
        pub steady: bool,
        pub stale_t: f32,
        pub landed_t: f32,
        pub live: bool,
        pub launched: bool,
        pub wish: V2,
        pub hits: u16,
        pub travel: f32,
        pub power: f32,
        pub held_ticks: u8,
        pub was_attack: bool,
        pub was_evade: bool,
        pub was_awaken: bool,
        pub buf_attack: u8,
        pub buf_evade: u8,
        pub buf_awaken: u8,
        pub safe_t: f32,
        pub offset: V2,
        pub lean: f32,
        pub facing_at: i8,
        pub spin: f32,
        pub turned: bool,
        pub clasp: u8,
        pub heaped: bool,
        pub bit: bool,
        pub chases: bool,
        pub open_coil: bool,
        pub brain: Brain,
    }

    pub struct Glimpse {
        pub pos: V2,
        pub vel: V2,
        pub yaw: f32,
        pub act: Act,
        pub act_t: f32,
        pub charge: f32,
        pub open: f32,
    }

    pub struct Squad {
        pub heat: f32,
        pub trigger: f32,
        pub cool: f32,
        pub sort_t: f32,
        pub join_t: f32,
        pub turn_t: f32,
        pub trap_t: f32,
        pub heap_t: f32,
        pub quiet: f32,
        pub guard: Guard,
        pub thin: f32,
        pub pairs: [i8; 7],
        pub apart: [f32; 7],
    }

    pub struct Config {
        pub seed: u32,
        pub difficulty: Difficulty,
        pub skill: Skill,
        pub mode: Mode,
        pub defenders: u8,
        pub raider_slot: u8,
        pub raids: u8,
        pub powers: bool,
    }

    pub struct World {
        pub config: Config,
        pub rng: Rng,
        pub tick: u32,
        pub time: f32,
        pub flow: f32,
        pub pace: f32,
        pub stop: u8,
        pub slow: u16,
        pub slow_flow: f32,
        pub slow_pace: f32,
        pub phantom: u16,
        pub zone: u16,
        pub reads: u8,
        pub opening: u8,
        pub opened: bool,
        pub broke: u8,
        pub broken: bool,
        pub doubted: bool,
        pub phase: Phase,
        pub phase_t: f32,
        pub raiding: u8,
        pub raider: u8,
        pub breath: f32,
        pub meter: [f32; 2],
        pub danger: f32,
        pub threat: V2,
        pub threat_t: f32,
        pub baulk: bool,
        pub bonus: bool,
        pub bonus_open: bool,
        pub lobbies: bool,
        pub dug_out: bool,
        pub rest: V2,
        pub ease: f32,
        pub greets: i8,
        pub climb: f32,
        pub crossed: bool,
        pub deepest: f32,
        pub tags: u8,
        pub feints: u8,
        pub alarmed: bool,
        pub sprinted: bool,
        pub chain: u8,
        pub chain_t: f32,
        pub grip: f32,
        pub held_t: f32,
        pub flat: f32,
        pub mark: i8,
        pub steer: V2,
        pub heave_t: f32,
        pub low: f32,
        pub fall_at: f32,
        pub score: [u8; 2],
        pub outs: [[i8; 7]; 2],
        pub out_count: [u8; 2],
        pub empties: [u8; 2],
        pub do_or_die: bool,
        pub stood: bool,
        pub rally_t: f32,
        pub raid_no: u8,
        pub next_raider: [u8; 2],
        pub outcome: Outcome,
        pub points: u8,
        pub squad: Squad,
        pub guards: [Guard; 2],
        pub pilot: Pilot,
        pub seen: [Glimpse; 24],
        pub seen_at: u8,
        pub seen_acc: f32,
        pub p: [Player; 14],
    }
}

/// The world plus this tick's events, which are output only and never part of a snapshot.
pub struct Sim {
    pub w: World,
    pub events: [Event; MAX_EVENTS],
    pub event_count: usize,
}

const VERSION: u32 = 0x5355_000E;
pub const SNAPSHOT_MAX: usize = 4608;

impl core::ops::Deref for Sim {
    type Target = World;
    fn deref(&self) -> &World {
        &self.w
    }
}
impl core::ops::DerefMut for Sim {
    fn deref_mut(&mut self) -> &mut World {
        &mut self.w
    }
}

const TEMPERS: [Temper; 7] = [Temper::Ghost, Temper::Hothead, Temper::Wall, Temper::Captain, Temper::Patient, Temper::Rookie, Temper::Hunter];

impl Sim {
    pub fn new(config: Config) -> Sim {
        let mut w = World { config, rng: Rng::new(config.seed), flow: 1.0, pace: 1.0, meter: [0.0; 2], outs: [[NOBODY; 7]; 2], mark: NOBODY, greets: NOBODY, ..World::default() };
        for (i, p) in w.p.iter_mut().enumerate() {
            p.id = i as u8;
            p.side = (i / TEAM) as u8;
            p.slot = (i % TEAM) as u8;
            p.temper = TEMPERS[p.slot as usize];
            p.on_mat = true;
        }
        let count = config.defenders.clamp(1, 7) as usize;
        const KEEP: [u8; 7] = [3, 0, 6, 2, 4, 1, 5];
        for slot in &KEEP[count..] {
            w.send_off(1, *slot as i8);
        }
        w.next_raider[0] = config.raider_slot % TEAM as u8;
        let mut s = Sim { w, events: [Event::default(); MAX_EVENTS], event_count: 0 };
        s.begin_raid(0);
        if s.config.mode == Mode::LineUp {
            s.phase = Phase::Over;
            s.line_up(0);
        }
        s
    }

    pub fn emit(&mut self, e: Event) {
        if self.event_count < MAX_EVENTS {
            self.events[self.event_count] = e;
            self.event_count += 1;
        }
    }

    pub fn snapshot(&self, buf: &mut [u8]) -> usize {
        let mut w = Writer { buf, at: 8 };
        self.w.put(&mut w);
        let end = w.at;
        if end > buf.len() {
            return 0;
        }
        let sum = checksum(&buf[8..end]);
        buf[..4].copy_from_slice(&VERSION.to_le_bytes());
        buf[4..8].copy_from_slice(&sum.to_le_bytes());
        end
    }

    pub fn restore(&mut self, buf: &[u8]) -> bool {
        if buf.len() < 8 || buf[..4] != VERSION.to_le_bytes() || buf[4..8] != checksum(&buf[8..]).to_le_bytes() {
            return false;
        }
        let mut r = Reader { buf, at: 8 };
        let w = World::get(&mut r);
        if r.at != buf.len() || w.raider as usize >= PLAYERS || w.raiding > 1 {
            return false;
        }
        self.w = w;
        self.event_count = 0;
        true
    }

    pub fn hash(&self) -> u32 {
        let mut buf = [0; SNAPSHOT_MAX];
        let n = self.snapshot(&mut buf);
        checksum(&buf[..n])
    }
}

impl Player {
    pub fn set(&self) -> bool {
        self.poise >= T.set && matches!(self.act, Act::Move | Act::Ready)
    }
    pub(crate) fn dodges(&self) -> bool {
        self.buf_evade > 0 && self.landed_t == 0.0
    }
}

impl World {
    pub fn r(&self) -> &Player {
        &self.p[self.raider as usize]
    }
    pub fn rm(&mut self) -> &mut Player {
        &mut self.p[self.raider as usize]
    }
    pub fn defenders(&self) -> core::ops::Range<usize> {
        let a = (1 - self.raiding as usize) * TEAM;
        a..a + TEAM
    }
    /// Defenders still able to tackle.
    pub fn active(&self) -> usize {
        self.defenders().filter(|&i| self.p[i].active()).count()
    }
    pub fn holders(&self) -> usize {
        self.defenders().filter(|&i| self.p[i].grips()).count()
    }
    /// Men lying on a floored raider for good measure, who add nothing to the grip.
    pub fn heap(&self) -> usize {
        self.defenders().filter(|&i| self.p[i].heaped).count()
    }
    pub fn last_stand(&self) -> bool {
        self.active() <= T.last_stand as usize
    }
    /// Defenders lifted by a Last Stand or by their own full meter.
    pub fn fired_up(&self) -> bool {
        self.rally_t > 0.0 || self.last_stand()
    }
    /// Raids in this match, both sides counted; a config of 0 asks for a full one.
    /// The first level's defence only stands about, which teaches raiding but would leave a person defending alone.
    pub(crate) fn difficulty(&self) -> Difficulty {
        let backed = self.config.difficulty == Difficulty::First && self.defenders().any(|i| self.p[i].human);
        if backed { Difficulty::Easy } else { self.config.difficulty }
    }

    pub fn raids(&self) -> u8 {
        if self.config.raids == 0 { T.raids } else { self.config.raids }
    }
    /// He has gone in too deep to turn back for nothing: he owes a touch or the baulk line.
    pub fn owes(&self) -> bool {
        self.phase == Phase::Raid && self.crossed && self.tags == 0 && !self.bonus && !self.baulk && self.deepest >= T.commit
    }
    /// Room left to the nearer sideline.
    pub fn room(&self) -> f32 {
        self.side_line() - self.r().pos.z.abs()
    }
    /// The man a person on `side` should be steering in defence: `current` while he is up, the man who has hold of the raider if `current` is out of it, then whoever can best cut the raider off.
    pub fn best_placed(&self, side: u8, current: i8) -> i8 {
        let able = |p: &Player| p.active() && !matches!(p.act, Act::Blown | Act::Down | Act::Rise);
        let own = side as usize * TEAM..(side as usize + 1) * TEAM;
        if side == self.raiding {
            return self.raider as i8;
        }
        let holder = own.clone().find(|&i| self.p[i].grips()).filter(|_| self.r().act == Act::Struggle);
        let late = |c: usize| self.p[c].act != Act::Hold && (matches!(self.p[c].act, Act::Whiff | Act::Stagger) || (self.p[c].pos - self.r().pos).len() > T.reach_hold);
        if usize::try_from(current).is_ok_and(|c| own.contains(&c) && able(&self.p[c]) && !(holder.is_some() && late(c))) {
            return current;
        }
        if let Some(i) = holder {
            return i as i8;
        }
        let r = self.r();
        let cut = r.pos + v2(if self.tags > 0 { -1.4 } else { 0.0 }, 0.0) + r.vel * 0.25;
        let cost = |i: usize| (self.p[i].pos - cut).len() + if self.p[i].act == Act::Move { 0.0 } else { 1.0 };
        let on = own.clone().filter(|&i| able(&self.p[i])).min_by(|&a, &b| cost(a).total_cmp(&cost(b)));
        on.or_else(|| own.clone().find(|&i| self.p[i].on_mat)).map_or(current, |i| i as i8)
    }
    pub fn side_line(&self) -> f32 {
        if self.lobbies { T.court.half_width } else { T.court.half_width - T.court.lobby }
    }
    pub fn glimpse(&self, ago: u8) -> &Glimpse {
        &self.seen[(self.seen_at as usize + MEMORY - (ago as usize).min(MEMORY - 1)) % MEMORY]
    }
    pub fn awake(&self) -> bool {
        self.r().awake_t > 0.0
    }
}

impl Player {
    pub fn active(&self) -> bool {
        self.on_mat
    }
    pub fn start(&mut self, act: Act, span: f32, hit: f32) {
        self.act = act;
        self.spin = 0.0;
        self.act_t = 0.0;
        self.act_span = span;
        self.act_hit = hit;
        self.heaped &= matches!(act, Act::Windup | Act::Tackle | Act::Hold);
        self.chases &= act == Act::Windup;
    }
    pub fn go(&mut self, act: Act) {
        self.start(act, 0.0, 0.0);
    }
    pub fn facing(&self) -> V2 {
        V2::from_yaw(self.yaw)
    }
    /// Holds him inside a box, and stops his legs with him.
    pub fn keep_in(&mut self, lo: V2, hi: V2) {
        let at = v2(self.pos.x.clamp(lo.x, hi.x), self.pos.z.clamp(lo.z, hi.z));
        let out = self.pos - at;
        if out.x * self.vel.x > 0.0 {
            self.vel.x = 0.0;
        }
        if out.z * self.vel.z > 0.0 {
            self.vel.z = 0.0;
        }
        self.pos = at;
    }
    /// His tackle takes him off his feet.
    pub fn grips(&self) -> bool {
        self.act == Act::Hold && !self.heaped
    }
    pub fn dives(&self) -> bool {
        !matches!(self.tackle, TackleKind::Waist | TackleKind::Block)
    }
    pub fn solid(&self) -> bool {
        self.active() && !matches!(self.act, Act::Blown | Act::Down | Act::Rise | Act::Hold | Act::Bench) && self.y < 0.45
    }
}
