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
        pub job: Job,
        /// Where the shape wants him, and how fast he may go there.
        pub post: V2,
        pub haste: f32,
        /// Seconds until he starts what he was told, then seconds since.
        pub delay: f32,
        pub job_t: f32,
        pub kind: TackleKind,
        /// Seconds until he falls for a feint, 0 when he has not.
        pub bite_t: f32,
        pub aim: f32,
        pub sway: f32,
        pub close_t: f32,
    }

    pub struct Pilot {
        pub style: Style,
        pub stage: u8,
        pub stage_t: f32,
        pub side: f32,
        pub rest_t: f32,
        pub patience: f32,
        pub dodge_at: f32,
        pub watch: i8,
        pub sway: f32,
        pub tap_t: f32,
        pub greed: u8,
    }

    pub struct Player {
        pub id: u8,
        pub side: u8,
        pub slot: u8,
        pub role: Role,
        pub link: i8,
        pub raider: bool,
        pub human: bool,
        pub on_mat: bool,
        /// Has touched the raider or been touched, so he is out if the raider gets home.
        pub touched: bool,
        pub spent: bool,
        pub baiting: bool,
        pub pos: V2,
        pub y: f32,
        pub vel: V2,
        pub yaw: f32,
        pub act: Act,
        pub act_t: f32,
        pub act_span: f32,
        pub act_hit: f32,
        pub dir: V2,
        pub target: i8,
        pub limb: Limb,
        pub tackle: TackleKind,
        pub aura: f32,
        pub intent: f32,
        pub stamina: f32,
        pub live: bool,
        pub hit: bool,
        /// How sure the hold he went for was, when he went.
        pub odds: f32,
        pub pull_t: f32,
        /// How far a person's dive bends after the raider, radians a second.
        pub steer: f32,
        pub sprawl: bool,
        pub wish: V2,
        pub travel: f32,
        pub was_touch: bool,
        pub was_dodge: bool,
        pub was_burst: bool,
        pub was_awaken: bool,
        pub buf_touch: u8,
        pub buf_dodge: u8,
        pub buf_burst: u8,
        /// Seconds left of a dash, then seconds he is off balance after it.
        pub burst_t: f32,
        pub open_t: f32,
        /// The touch he throws came out of a dash.
        pub rushed: bool,
        pub safe_t: f32,
        pub offset: V2,
        pub lean: f32,
        pub home_t: f32,
        pub running: bool,
        pub clasp: u8,
        pub brain: Brain,
    }

    pub struct Glimpse {
        pub pos: V2,
        pub vel: V2,
        pub yaw: f32,
        pub act: Act,
        pub open: bool,
        pub running: bool,
    }

    pub struct Squad {
        pub play: Play,
        pub play_t: f32,
        pub lead: i8,
        pub mate: i8,
        pub anchor: V2,
        pub cool: f32,
        pub join_t: f32,
        /// Seconds he has stood still, hugged a side line, stayed deep, faced one corner and had his back to them.
        pub still_t: f32,
        pub side_t: f32,
        pub deep_t: f32,
        pub corner_t: f32,
        pub back_t: f32,
        pub loiter_t: f32,
        pub rush_t: f32,
        pub feints: f32,
        pub sprung: bool,
        /// Side the way home is shut from.
        pub way: f32,
    }

    pub struct Config {
        pub seed: u32,
        pub difficulty: Difficulty,
        pub skill: Skill,
        pub mode: Mode,
        /// Bit per slot, for each side.
        pub mat: [u8; 2],
        pub side: u8,
        pub raider_slot: u8,
        pub raids: u8,
        pub empties: u8,
        /// Seconds in each half of a match, or 0 for a match of `raids` raids.
        pub half: u16,
        /// For each side, 1 + the slot who raids whenever he is on the mat, or 0 to take turns.
        pub captain: [u8; 2],
        pub style: Style,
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
        pub phase: Phase,
        pub phase_t: f32,
        pub lesson: Lesson,
        pub raiding: u8,
        pub raider: u8,
        pub breath: f32,
        pub danger: f32,
        pub threat: V2,
        pub threat_t: f32,
        pub baulk: bool,
        pub bonus: bool,
        pub bonus_t: f32,
        pub bonus_open: bool,
        pub few: bool,
        pub strays: u8,
        pub lobbies: bool,
        pub crossed: bool,
        pub deepest: f32,
        pub tags: u8,
        pub hands: u8,
        pub grip: f32,
        pub held_t: f32,
        pub heave_t: f32,
        pub score: [u8; 2],
        pub outs: [[i8; 7]; 2],
        pub out_count: [u8; 2],
        pub empties: [u8; 2],
        pub do_or_die: bool,
        pub raid_no: u8,
        pub next_raider: [u8; 2],
        /// Seconds left in this half. A raid under way when it runs out is played to its end.
        pub clock: f32,
        pub half_no: u8,
        /// The sides have changed ends.
        pub turned: bool,
        /// The result being shown is the last of the first half.
        pub interval: bool,
        /// The raid that has just ended was a super raid, a super tackle or an all out.
        pub earned: bool,
        /// Raids past full time, two at a time, while the scores are level.
        pub extra: u8,
        pub outcome: Outcome,
        pub points: u8,
        /// How near a person on each side is to awakening, 0 to 1. It carries over from raid to raid.
        pub fire: [f32; 2],
        /// Who is awake or worn out by it, seconds left of the one, then of the other.
        pub awake: i8,
        pub awake_t: f32,
        pub weary_t: f32,
        pub squad: Squad,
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

const VERSION: u32 = 0x5355_0006;
pub const SNAPSHOT_MAX: usize = 4096;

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

impl Sim {
    pub fn new(config: Config) -> Sim {
        let mut w = World { config, rng: Rng::new(config.seed), flow: 1.0, pace: 1.0, outs: [[NOBODY; 7]; 2], awake: NOBODY, ..World::default() };
        for (i, p) in w.p.iter_mut().enumerate() {
            p.id = i as u8;
            p.side = (i / TEAM) as u8;
            p.slot = (i % TEAM) as u8;
        }
        let side = config.side.min(1);
        w.next_raider = [config.raider_slot % TEAM as u8; 2];
        for s in 0..2 {
            for slot in 0..TEAM {
                if config.mat[s] >> slot & 1 == 0 {
                    w.send_off(s, slot as i8);
                }
            }
            if w.out_count[s] as usize == TEAM {
                w.outs[s] = [NOBODY; 7];
                w.out_count[s] = 0;
            }
        }
        w.empties[side as usize] = config.empties;
        w.clock = config.half as f32;
        w.half_no = 1;
        let mut s = Sim { w, events: [Event::default(); MAX_EVENTS], event_count: 0 };
        s.begin_raid(side);
        s
    }

    /// Moves a guided first raid on to its next part.
    pub fn teach(&mut self, lesson: Lesson) {
        self.lesson = lesson;
        self.squad.sprung = false;
        self.squad.lead = NOBODY;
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
        self.defenders().filter(|&i| self.p[i].act == Act::Hold).count()
    }
    /// Three or fewer when the raid began, so a tackle is worth two.
    pub fn super_on(&self) -> bool {
        self.few
    }
    pub fn guided(&self) -> bool {
        self.config.mode == Mode::Lesson
    }
    /// Bit per slot still in the game on `side`.
    pub fn mat(&self, side: usize) -> u8 {
        let n = self.out_count[side] as usize;
        self.outs[side][..n].iter().fold(0x7f, |m, &slot| m & !(1 << slot))
    }
    /// What getting home now would be worth.
    pub fn stake(&self) -> u8 {
        self.tags + self.bonus as u8 + self.strays.count_ones() as u8
    }
    /// Raids in this match, both sides counted; a config of 0 asks for a full one.
    pub fn raids(&self) -> u8 {
        if self.config.raids == 0 { T.raids } else { self.config.raids }
    }
    /// Room left to the nearer sideline.
    pub fn room(&self) -> f32 {
        self.side_line() - self.r().pos.z.abs()
    }
    /// Side 1 raids the other way, and so does everybody after half time.
    pub fn mirrored(&self) -> bool {
        (self.raiding == 1) != self.turned
    }
    /// A person is defending, so the robots beside him leave the first move to him.
    pub fn led(&self) -> bool {
        self.captain().is_some()
    }
    pub(crate) fn captain(&self) -> Option<usize> {
        self.defenders().find(|&i| self.p[i].human && self.p[i].active())
    }
    /// The man a person on `side` should be steering in defence: `current` while he is up, then whoever can best cut the raider off.
    pub fn best_placed(&self, side: u8, current: i8) -> i8 {
        let able = |p: &Player| p.active() && !matches!(p.act, Act::Down | Act::Rise);
        let own = side as usize * TEAM..(side as usize + 1) * TEAM;
        if side == self.raiding {
            return self.raider as i8;
        }
        if usize::try_from(current).is_ok_and(|c| own.contains(&c) && able(&self.p[c])) {
            return current;
        }
        self.relief(side, NOBODY).unwrap_or_else(|| own.clone().find(|&i| self.p[i].on_mat).map_or(current, |i| i as i8))
    }
    /// The best placed man on `side` to take over from `current`: whoever can best cut the raider off.
    pub fn relief(&self, side: u8, current: i8) -> Option<i8> {
        let able = |p: &Player| p.active() && !matches!(p.act, Act::Down | Act::Rise);
        let r = self.r();
        let cut = r.pos + v2(if self.tags > 0 { -1.4 } else { 0.0 }, 0.0) + r.vel * 0.25;
        let cost = |i: usize| (self.p[i].pos - cut).len() + if self.p[i].act == Act::Move { 0.0 } else { 1.0 };
        if side == self.raiding {
            return None;
        }
        self.defenders().filter(|&i| i as i8 != current && able(&self.p[i])).min_by(|&a, &b| cost(a).total_cmp(&cost(b))).map(|i| i as i8)
    }
    pub fn side_line(&self) -> f32 {
        if self.lobbies { T.court.half_width } else { T.court.half_width - T.court.lobby }
    }
    pub fn glimpse(&self, ago: u8) -> &Glimpse {
        &self.seen[(self.seen_at as usize + MEMORY - (ago as usize).min(MEMORY - 1)) % MEMORY]
    }
}

impl Player {
    pub fn active(&self) -> bool {
        self.on_mat && !self.spent
    }
    pub fn start(&mut self, act: Act, span: f32, hit: f32) {
        self.act = act;
        self.act_t = 0.0;
        self.act_span = span;
        self.act_hit = hit;
    }
    pub fn go(&mut self, act: Act) {
        self.start(act, 0.0, 0.0);
    }
    pub fn facing(&self) -> V2 {
        V2::from_yaw(self.yaw)
    }
    pub fn solid(&self) -> bool {
        self.active() && !matches!(self.act, Act::Down | Act::Rise | Act::Hold | Act::Bench) && self.y < 0.45
    }
}
