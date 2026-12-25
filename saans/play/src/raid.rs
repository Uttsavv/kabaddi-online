//! One raid, in the raid frame: the mid line is z = 0 and the defenders own z > 0.

use crate::moves::{Act, Dodge, Input, Level, Limb, Tackle};
use crate::rng::Rng;
use crate::roster::athlete_of;
use glam::{Vec2, vec2};
use saans_rules::{Ending, Players, RAID_SECONDS, RaidFacts, SQUAD, Side, mat};

pub const TICK: f32 = 1.0 / 60.0;
pub const BEAT_SECONDS: f32 = 0.46;
pub const ZONE_SECONDS: f32 = 7.0;
const START_Z: f32 = -1.5;
const LINE_REACH: f32 = 0.95;
const DODGE_COST: f32 = 0.17;
const EDGE_GRACE: f32 = 0.28;
const NEAR_MISS: f32 = 0.55;
const MAX_GRIPS: usize = 5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum RaiderState {
    Free,
    Reaching {
        t: f32,
        limb: Limb,
        target: Option<usize>,
        landed: bool,
    },
    Dodging {
        kind: Dodge,
        t: f32,
        dir: Vec2,
    },
    Held {
        t: f32,
        shove: Vec2,
    },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DefenderState {
    Guard,
    Windup {
        tackle: Tackle,
        t: f32,
        seconds: f32,
        feint: Option<Tackle>,
    },
    Lunge {
        tackle: Tackle,
        t: f32,
        dir: Vec2,
    },
    Sprawl {
        t: f32,
    },
    Broken {
        t: f32,
    },
    Grip {
        tackle: Tackle,
        offset: Vec2,
    },
}

#[derive(Clone, Debug)]
pub struct Raider {
    pub player: usize,
    pub pos: Vec2,
    pub vel: Vec2,
    pub facing: Vec2,
    pub state: RaiderState,
    pub energy: f32,
    pub fight: f32,
    pub lean: Dodge,
}

#[derive(Clone, Debug)]
pub struct Defender {
    pub player: usize,
    pub pos: Vec2,
    pub vel: Vec2,
    pub facing: Vec2,
    pub state: DefenderState,
    pub touched: bool,
    pub stepped_out: bool,
    pub cooldown: f32,
}

impl Defender {
    #[must_use]
    pub fn ready(&self) -> bool {
        self.state == DefenderState::Guard && !self.stepped_out
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Event {
    CrossedBaulk,
    CrossedBonus,
    Windup { defender: usize, tackle: Tackle },
    Reached { limb: Limb },
    Touched { defender: usize },
    Dodged { defender: usize, kind: Dodge },
    Caught { defender: usize, tackle: Tackle },
    PiledOn { defender: usize },
    Beat { clean: bool },
    SteppedOut { defender: usize },
    Linked { defender: usize },
    ZoneOpened,
    Winded,
    Ended(Ending),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Seat {
    Raider,
    Defence,
    Nobody,
}

#[derive(Clone, Copy, Debug)]
pub struct Setup {
    pub raiders: Side,
    pub raider: usize,
    pub defenders: Players,
    pub bonus_line: Option<f32>,
    pub do_or_die: bool,
    pub level: Level,
    pub seat: Seat,
    pub focus: [f32; 2],
    pub seed: u32,
}

#[derive(Clone, Debug)]
pub struct Raid {
    pub setup: Setup,
    pub raider: Raider,
    pub defenders: Vec<Defender>,
    pub clock: f32,
    pub contact: bool,
    pub crossed_baulk: bool,
    pub crossed_bonus: bool,
    pub entered: bool,
    pub ending: Option<Ending>,
    pub time_scale: f32,
    pub focus: [f32; 2],
    pub zone: [f32; 2],
    pub lead: usize,
    pub link: Option<(usize, f32)>,
    pub beat: f32,
    pub elapsed: f32,
    pub(crate) rng: Rng,
    pub(crate) brain: crate::brain::Brain,
    hold_slow: (f32, f32),
    edge_push: f32,
}

pub(crate) fn toward(from: Vec2, to: Vec2) -> Vec2 {
    (to - from).normalize_or(vec2(0.0, 1.0))
}

fn approach(current: Vec2, target: Vec2, accel: f32, dt: f32) -> Vec2 {
    let delta = target - current;
    current + delta.clamp_length_max(accel * dt)
}

impl Raid {
    #[must_use]
    pub fn new(setup: Setup) -> Self {
        let mut rng = Rng::new(setup.seed);
        let defenders: Vec<Defender> = setup
            .defenders
            .iter()
            .map(|player| Defender {
                player,
                pos: Vec2::ZERO,
                vel: Vec2::ZERO,
                facing: vec2(0.0, -1.0),
                state: DefenderState::Guard,
                touched: false,
                stepped_out: false,
                cooldown: rng.range(0.6, 1.8),
            })
            .collect();
        let mut raid = Raid {
            raider: Raider {
                player: setup.raider,
                pos: vec2(0.0, START_Z),
                vel: Vec2::ZERO,
                facing: vec2(0.0, 1.0),
                state: RaiderState::Free,
                energy: 1.0,
                fight: 1.0,
                lean: Dodge::Side,
            },
            lead: defenders.len() / 2,
            defenders,
            clock: RAID_SECONDS,
            contact: false,
            crossed_baulk: false,
            crossed_bonus: false,
            entered: false,
            ending: None,
            time_scale: 1.0,
            focus: setup.focus,
            zone: [0.0; 2],
            link: None,
            beat: 0.0,
            elapsed: 0.0,
            brain: crate::brain::Brain::new(&mut rng),
            rng,
            hold_slow: (0.0, 1.0),
            edge_push: 0.0,
            setup,
        };
        for i in 0..raid.defenders.len() {
            raid.defenders[i].pos = raid.post(i);
        }
        raid
    }

    #[must_use]
    pub fn facts(&self, ending: Ending) -> RaidFacts {
        let pick = |f: fn(&Defender) -> bool| {
            self.defenders
                .iter()
                .filter(|d| f(d))
                .map(|d| d.player)
                .collect()
        };
        RaidFacts {
            raider: self.raider.player,
            touched: pick(|d| d.touched),
            defenders_stepped_out: pick(|d| d.stepped_out),
            crossed_baulk: self.crossed_baulk,
            crossed_bonus: self.crossed_bonus,
            ending,
        }
    }

    #[must_use]
    pub fn raider_zone(&self) -> bool {
        self.zone[self.setup.raiders.index()] > 0.0
    }

    #[must_use]
    pub fn defence_zone(&self) -> bool {
        self.zone[self.setup.raiders.other().index()] > 0.0
    }

    #[must_use]
    pub fn grips(&self) -> usize {
        self.defenders
            .iter()
            .filter(|d| matches!(d.state, DefenderState::Grip { .. }))
            .count()
    }

    #[must_use]
    pub fn touches(&self) -> usize {
        self.defenders.iter().filter(|d| d.touched).count()
    }

    #[must_use]
    pub fn threat(&self) -> Option<(usize, Tackle)> {
        self.defenders
            .iter()
            .enumerate()
            .filter_map(|(i, d)| match d.state {
                DefenderState::Windup { tackle, .. } | DefenderState::Lunge { tackle, .. } => {
                    Some((i, tackle, d.pos.distance_squared(self.raider.pos)))
                }
                DefenderState::Guard
                | DefenderState::Sprawl { .. }
                | DefenderState::Broken { .. }
                | DefenderState::Grip { .. } => None,
            })
            .filter(|&(_, _, d2)| d2 < 9.0)
            .min_by(|a, b| a.2.total_cmp(&b.2))
            .map(|(i, tackle, _)| (i, tackle))
    }

    /// Signed distance to the closest pulse of the struggle rhythm, in beats.
    #[must_use]
    pub fn beat_error(&self) -> f32 {
        let phase = (self.beat / BEAT_SECONDS).fract();
        phase.min(1.0 - phase)
    }

    fn side_limit(&self) -> f32 {
        if self.contact {
            mat::HALF_WIDTH
        } else {
            mat::PLAY_HALF_WIDTH
        }
    }

    fn slow(&mut self, seconds: f32, scale: f32) {
        if self.setup.seat != Seat::Nobody {
            self.hold_slow = (seconds, scale);
        }
    }

    fn raider_side(&self) -> usize {
        self.setup.raiders.index()
    }

    fn gain_focus(&mut self, side: usize, amount: f32) {
        self.focus[side] = (self.focus[side] + amount).min(1.0);
    }

    pub fn step(&mut self, input: Input) -> Vec<Event> {
        let mut events = vec![];
        if self.ending.is_some() {
            return events;
        }
        self.update_time_scale();
        let dt = TICK * self.time_scale;
        self.elapsed += dt;
        self.beat += dt;
        self.clock = (self.clock - dt).max(0.0);
        for z in &mut self.zone {
            *z = (*z - dt).max(0.0);
        }

        let raider_input = if self.setup.seat == Seat::Raider {
            input
        } else {
            self.think_raider(dt)
        };
        let lead_input = (self.setup.seat == Seat::Defence).then_some(input);

        self.move_raider(raider_input, dt, &mut events);
        if let Some(input) = lead_input {
            self.command_defence(input, &mut events);
        }
        self.move_defenders(lead_input.map(|i| i.steer), dt, &mut events);
        self.resolve_lunges(&mut events);
        self.resolve_grips(&mut events);
        self.judge(&mut events);
        events
    }

    fn update_time_scale(&mut self) {
        let (left, scale) = self.hold_slow;
        let target = if left > 0.0 {
            self.hold_slow.0 = left - TICK;
            scale
        } else if self.setup.seat == Seat::Raider
            && self.raider.state == RaiderState::Free
            && self.threat().is_some()
        {
            self.setup.level.read_slowdown()
        } else {
            1.0
        };
        let rate = if target < self.time_scale { 0.45 } else { 0.12 };
        self.time_scale += (target - self.time_scale) * rate;
    }

    fn open_zone(&mut self, side: usize, events: &mut Vec<Event>) {
        if self.focus[side] >= 1.0 {
            self.focus[side] = 0.0;
            self.zone[side] = ZONE_SECONDS;
            self.slow(0.9, 0.12);
            events.push(Event::ZoneOpened);
        }
    }

    fn move_raider(&mut self, input: Input, dt: f32, events: &mut Vec<Event>) {
        let zone = self.raider_zone();
        let stats = athlete_of(self.setup.raiders, self.raider.player);
        let steer = input.steer.clamp_length_max(1.0);
        if input.act == Some(Act::Zone) {
            self.open_zone(self.raider_side(), events);
        }
        self.raider.energy = (self.raider.energy + 0.15 * dt).min(1.0);

        match self.raider.state {
            RaiderState::Free => {
                let legs = if self.setup.seat == Seat::Defence {
                    self.setup.level.legs()
                } else {
                    1.0
                };
                let top = 3.7 * legs * stats.speed * if zone { 1.22 } else { 1.0 };
                self.raider.vel = approach(self.raider.vel, steer * top, 26.0, dt);
                self.face_raider(steer, dt);
                match input.act {
                    Some(Act::Touch) => self.reach(steer, events),
                    Some(Act::Dodge(kind)) => self.dodge(kind, steer, events),
                    Some(Act::Tackle(_) | Act::Chain | Act::Zone) | None => {}
                }
            }
            RaiderState::Reaching {
                t,
                limb,
                target,
                landed,
            } => {
                let t = t + dt;
                self.raider.vel *= 1.0 - (5.0 * dt).min(1.0);
                let mut landed = landed;
                let phase = t / limb.seconds();
                if !landed && (0.25..0.7).contains(&phase) {
                    landed = self.try_touch(limb, target, stats.reach, events);
                }
                self.raider.state = if phase >= 1.0 {
                    RaiderState::Free
                } else {
                    RaiderState::Reaching {
                        t,
                        limb,
                        target,
                        landed,
                    }
                };
                if phase > 0.55
                    && let Some(Act::Dodge(kind)) = input.act
                {
                    self.dodge(kind, steer, events);
                }
            }
            RaiderState::Dodging { kind, t, dir } => {
                let t = t + dt;
                let phase = t / kind.seconds();
                let ease = (1.15 - phase * 0.75).max(0.0);
                self.raider.vel = dir * kind.speed() * ease * if zone { 1.15 } else { 1.0 };
                self.raider.state = if phase >= 1.0 {
                    RaiderState::Free
                } else {
                    RaiderState::Dodging { kind, t, dir }
                };
            }
            RaiderState::Held { t, shove } => {
                self.struggle(input, t, shove, dt, events);
            }
        }

        self.brake_at_edges(steer, dt);
        self.raider.pos += self.raider.vel * dt;
        if self.raider.pos.y > 0.05 {
            self.entered = true;
        }
        if !self.crossed_baulk && self.raider.pos.y + 0.2 > mat::BAULK {
            self.crossed_baulk = true;
            events.push(Event::CrossedBaulk);
        }
        if let Some(line) = self.setup.bonus_line
            && !self.crossed_bonus
            && self.raider.pos.y + 0.15 > line
        {
            self.crossed_bonus = true;
            self.gain_focus(self.raider_side(), 0.2);
            events.push(Event::CrossedBonus);
        }
    }

    fn face_raider(&mut self, steer: Vec2, dt: f32) {
        let nearest = self
            .nearest_defender(|_| true)
            .map(|i| self.defenders[i].pos);
        let retreating = steer.y < -0.3 && self.contact;
        let want = match nearest {
            Some(p) if !retreating && p.distance(self.raider.pos) < 4.5 => {
                toward(self.raider.pos, p)
            }
            Some(_) | None if steer.length() > 0.2 => steer.normalize(),
            Some(_) | None => self.raider.facing,
        };
        self.raider.facing = (self.raider.facing + want * 12.0 * dt).normalize_or(want);
    }

    pub(crate) fn nearest_defender(&self, keep: impl Fn(&Defender) -> bool) -> Option<usize> {
        self.defenders
            .iter()
            .enumerate()
            .filter(|(_, d)| !d.stepped_out && keep(d))
            .min_by(|a, b| {
                let da = a.1.pos.distance_squared(self.raider.pos);
                let db = b.1.pos.distance_squared(self.raider.pos);
                da.total_cmp(&db)
            })
            .map(|(i, _)| i)
    }

    fn reach(&mut self, steer: Vec2, events: &mut Vec<Event>) {
        let origin = self.raider.pos;
        let aim = if steer.length() > 0.3 {
            steer.normalize()
        } else {
            self.raider.facing
        };
        let target = self
            .defenders
            .iter()
            .enumerate()
            .filter(|(_, d)| !d.stepped_out && !d.touched)
            .map(|(i, d)| {
                let gap = d.pos - origin;
                (i, gap.length() - 0.5 * gap.normalize_or_zero().dot(aim))
            })
            .filter(|&(_, cost)| cost < 2.3)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i);
        let (dir, gap) = target.map_or((aim, 1.0), |i| {
            let to = self.defenders[i].pos;
            (toward(origin, to), origin.distance(to))
        });
        let limb = if gap > 1.35 { Limb::Toe } else { Limb::Hand };
        self.raider.facing = dir;
        self.raider.vel = dir * 3.4;
        self.raider.state = RaiderState::Reaching {
            t: 0.0,
            limb,
            target,
            landed: false,
        };
        if let Some(i) = target
            && self.defenders[i].ready()
            && self.rng.chance(self.setup.level.reading() * 0.8)
        {
            self.defenders[i].vel = dir * 6.0;
        }
        events.push(Event::Reached { limb });
    }

    fn try_touch(
        &mut self,
        limb: Limb,
        target: Option<usize>,
        reach: f32,
        events: &mut Vec<Event>,
    ) -> bool {
        let range = limb.reach() * reach + if self.raider_zone() { 0.3 } else { 0.0 };
        let origin = self.raider.pos;
        let facing = self.raider.facing;
        let hit: Vec<usize> = self
            .defenders
            .iter()
            .enumerate()
            .filter(|(i, d)| {
                let gap = d.pos - origin;
                let ahead = gap.normalize_or(facing).dot(facing) > 0.75;
                !d.stepped_out
                    && !d.touched
                    && gap.length() < range
                    && (ahead || Some(*i) == target)
            })
            .map(|(i, _)| i)
            .take(if self.raider_zone() { 2 } else { 1 })
            .collect();
        for &i in &hit {
            self.defenders[i].touched = true;
            self.gain_focus(self.raider_side(), 0.3);
            events.push(Event::Touched { defender: i });
        }
        if !hit.is_empty() {
            self.contact = true;
            self.slow(0.32, 0.12);
        }
        !hit.is_empty()
    }

    fn dodge(&mut self, kind: Dodge, steer: Vec2, events: &mut Vec<Event>) {
        if !self.raider_zone() {
            if self.raider.energy < DODGE_COST {
                events.push(Event::Winded);
                return;
            }
            self.raider.energy -= DODGE_COST;
        }
        let dir = if kind == Dodge::Side {
            let axis = self
                .threat()
                .map_or(self.raider.facing, |(i, _)| {
                    toward(self.raider.pos, self.defenders[i].pos)
                })
                .perp();
            let wish = if steer.length() > 0.2 {
                steer
            } else {
                vec2(-self.raider.pos.x, -0.4)
            };
            axis * if axis.dot(wish) < 0.0 { -1.0 } else { 1.0 }
        } else if steer.length() > 0.2 {
            steer.normalize()
        } else {
            vec2(0.0, -1.0)
        };
        self.raider.state = RaiderState::Dodging { kind, t: 0.0, dir };
    }

    fn brake_at_edges(&mut self, steer: Vec2, dt: f32) {
        if matches!(self.raider.state, RaiderState::Held { .. }) {
            return;
        }
        let (pos, vel) = (self.raider.pos, &mut self.raider.vel);
        let limit = if self.contact {
            mat::HALF_WIDTH
        } else {
            mat::PLAY_HALF_WIDTH
        } - 0.18;
        let mut pushing = false;
        if pos.x.abs() > limit && pos.x * vel.x > 0.0 {
            pushing |= steer.x.abs() > 0.85;
            if self.edge_push < EDGE_GRACE {
                vel.x = 0.0;
            }
        }
        if pos.y > mat::HALF_LENGTH - 0.18 && vel.y > 0.0 {
            pushing |= steer.y > 0.85;
            if self.edge_push < EDGE_GRACE {
                vel.y = 0.0;
            }
        }
        self.edge_push = if pushing { self.edge_push + dt } else { 0.0 };
    }

    fn command_defence(&mut self, input: Input, events: &mut Vec<Event>) {
        let side = self.setup.raiders.other().index();
        if input.act == Some(Act::Zone) {
            self.open_zone(side, events);
        }
        if !self.defenders.get(self.lead).is_some_and(Defender::ready) {
            if let Some(next) = self.nearest_defender(Defender::ready) {
                self.lead = next;
            } else {
                return;
            }
        } else if input.steer.length() < 0.2
            && let Some(next) = self.nearest_defender(Defender::ready)
        {
            let gap = |i: usize| self.defenders[i].pos.distance(self.raider.pos);
            if gap(next) + 0.7 < gap(self.lead) {
                self.lead = next;
            }
        }
        match input.act {
            Some(Act::Tackle(tackle)) => {
                self.begin_windup(self.lead, tackle, 0.15, events);
                if let Some((partner, _)) = self.link
                    && self.defenders[partner].ready()
                {
                    self.begin_windup(partner, tackle, 0.19, events);
                }
            }
            Some(Act::Chain) => {
                let origin = self.defenders[self.lead].pos;
                let partner = (0..self.defenders.len())
                    .filter(|&i| i != self.lead && self.defenders[i].ready())
                    .min_by(|&a, &b| {
                        let d = |i: usize| self.defenders[i].pos.distance_squared(origin);
                        d(a).total_cmp(&d(b))
                    });
                if let Some(partner) = partner {
                    self.link = Some((partner, 4.0));
                    events.push(Event::Linked { defender: partner });
                }
            }
            Some(Act::Touch | Act::Dodge(_) | Act::Zone) | None => {}
        }
    }

    pub(crate) fn begin_windup(
        &mut self,
        i: usize,
        tackle: Tackle,
        seconds: f32,
        events: &mut Vec<Event>,
    ) {
        self.defenders[i].state = DefenderState::Windup {
            tackle,
            t: 0.0,
            seconds,
            feint: None,
        };
        self.plan_answer(tackle, seconds, i);
        events.push(Event::Windup {
            defender: i,
            tackle,
        });
    }

    fn move_defenders(&mut self, lead: Option<Vec2>, dt: f32, events: &mut Vec<Event>) {
        if let Some((partner, left)) = self.link {
            self.link =
                (left > dt && self.defenders[partner].ready()).then_some((partner, left - dt));
        }
        self.think_defence(dt, lead.is_some(), events);
        for i in 0..self.defenders.len() {
            let to_raider = toward(self.defenders[i].pos, self.raider.pos);
            let stats = athlete_of(self.setup.raiders.other(), self.defenders[i].player);
            let legs = if self.setup.seat == Seat::Raider {
                self.setup.level.legs()
            } else {
                1.0
            };
            let quick = legs * if self.defence_zone() { 1.2 } else { 1.0 } * stats.speed;
            let guard_target = self.guard_target(i);
            let held = matches!(self.raider.state, RaiderState::Held { .. });
            let contact = self.contact;
            let d = &mut self.defenders[i];
            d.cooldown = (d.cooldown - dt).max(0.0);
            match d.state {
                DefenderState::Guard if d.stepped_out => d.vel = Vec2::ZERO,
                DefenderState::Guard => {
                    let steer = match lead {
                        Some(steer) if i == self.lead && !held => steer.clamp_length_max(1.0),
                        Some(_) | None => ((guard_target - d.pos) * 2.2).clamp_length_max(1.0),
                    };
                    let top = if contact { 3.75 } else { 3.1 };
                    d.vel = approach(d.vel, steer * top * quick, 20.0, dt);
                    d.facing = (d.facing + to_raider * 10.0 * dt).normalize_or(to_raider);
                }
                DefenderState::Windup {
                    tackle,
                    t,
                    seconds,
                    feint,
                } => {
                    let t = t + dt;
                    d.vel = approach(d.vel, to_raider * 0.5, 20.0, dt);
                    d.facing = to_raider;
                    d.state = if t >= seconds {
                        let lead_time = 0.12;
                        let dir = toward(d.pos, self.raider.pos + self.raider.vel * lead_time);
                        DefenderState::Lunge {
                            tackle,
                            t: 0.0,
                            dir,
                        }
                    } else if let Some(tackle) = feint.filter(|_| t > seconds * 0.4) {
                        events.push(Event::Windup {
                            defender: i,
                            tackle,
                        });
                        DefenderState::Windup {
                            tackle,
                            t,
                            seconds: seconds + 0.12,
                            feint: None,
                        }
                    } else {
                        DefenderState::Windup {
                            tackle,
                            t,
                            seconds,
                            feint,
                        }
                    };
                }
                DefenderState::Lunge { tackle, t, dir } => {
                    let t = t + dt;
                    d.vel = dir * tackle.lunge_speed() * quick;
                    d.state = if t >= tackle.lunge_seconds() {
                        d.cooldown = 2.2;
                        DefenderState::Sprawl { t: 0.0 }
                    } else {
                        DefenderState::Lunge { tackle, t, dir }
                    };
                }
                DefenderState::Sprawl { t } => {
                    d.vel *= 1.0 - (7.0 * dt).min(1.0);
                    d.state = if t > 0.75 {
                        DefenderState::Guard
                    } else {
                        DefenderState::Sprawl { t: t + dt }
                    };
                }
                DefenderState::Broken { t } => {
                    d.vel *= 1.0 - (5.0 * dt).min(1.0);
                    d.state = if t > 1.5 {
                        DefenderState::Guard
                    } else {
                        DefenderState::Broken { t: t + dt }
                    };
                }
                DefenderState::Grip { offset, .. } => {
                    let want = self.raider.pos + offset;
                    d.vel = ((want - d.pos) * 14.0).clamp_length_max(8.0);
                    d.facing = to_raider;
                }
            }
            d.pos += d.vel * dt;
            d.pos.y = d.pos.y.clamp(0.12, mat::HALF_LENGTH - 0.1);
            let flying = matches!(
                d.state,
                DefenderState::Lunge { .. }
                    | DefenderState::Sprawl { .. }
                    | DefenderState::Broken { .. }
            );
            if !flying && !d.stepped_out {
                let limit = if contact {
                    mat::HALF_WIDTH
                } else {
                    mat::PLAY_HALF_WIDTH
                } - 0.12;
                d.pos.x = d.pos.x.clamp(-limit, limit);
            } else if !d.stepped_out
                && d.pos.x.abs()
                    > if contact {
                        mat::HALF_WIDTH
                    } else {
                        mat::PLAY_HALF_WIDTH
                    }
            {
                d.stepped_out = true;
                events.push(Event::SteppedOut { defender: i });
            }
        }
        self.separate_defenders();
    }

    fn separate_defenders(&mut self) {
        for a in 0..self.defenders.len() {
            for b in a + 1..self.defenders.len() {
                if !self.defenders[a].ready() || !self.defenders[b].ready() {
                    continue;
                }
                let gap = self.defenders[b].pos - self.defenders[a].pos;
                let overlap = 0.72 - gap.length();
                if overlap > 0.0 {
                    let push = gap.normalize_or(vec2(1.0, 0.0)) * overlap * 0.25;
                    self.defenders[a].pos -= push;
                    self.defenders[b].pos += push;
                }
            }
            if self.defenders[a].ready() && !matches!(self.raider.state, RaiderState::Held { .. }) {
                let gap = self.defenders[a].pos - self.raider.pos;
                let overlap = 0.6 - gap.length();
                if overlap > 0.0 {
                    self.defenders[a].pos += gap.normalize_or(vec2(0.0, 1.0)) * overlap;
                }
            }
        }
    }

    fn resolve_lunges(&mut self, events: &mut Vec<Event>) {
        for i in 0..self.defenders.len() {
            let DefenderState::Lunge { tackle, t, dir } = self.defenders[i].state else {
                continue;
            };
            let linked = self.link.is_some_and(|(p, _)| p == i || self.lead == i);
            let radius = tackle.radius() + if linked { 0.3 } else { 0.0 };
            let front = self.defenders[i].pos + dir * 0.25;
            let gap = front.distance(self.raider.pos);
            let beaten = match self.raider.state {
                RaiderState::Dodging { kind, .. } => {
                    kind == tackle.beaten_by() || self.raider_zone()
                }
                RaiderState::Free | RaiderState::Reaching { .. } | RaiderState::Held { .. } => {
                    false
                }
            };
            if self.defenders[i].stepped_out || gap > radius + if beaten { NEAR_MISS } else { 0.0 }
            {
                continue;
            }
            if beaten {
                let RaiderState::Dodging { kind, .. } = self.raider.state else {
                    continue;
                };
                self.defenders[i].state = DefenderState::Broken { t: 0.0 };
                self.defenders[i].cooldown = 2.5;
                self.gain_focus(self.raider_side(), 0.35);
                self.raider.energy = (self.raider.energy + DODGE_COST).min(1.0);
                self.slow(0.55, 0.14);
                events.push(Event::Dodged { defender: i, kind });
            } else if t > 0.04 {
                self.grab(i, tackle, dir);
                self.slow(0.4, 0.16);
                events.push(Event::Caught {
                    defender: i,
                    tackle,
                });
            }
        }
    }

    fn grab(&mut self, i: usize, tackle: Tackle, dir: Vec2) {
        let away = toward(self.raider.pos, self.defenders[i].pos);
        let distance = match tackle {
            Tackle::Ankle => 0.62,
            Tackle::Waist | Tackle::Dash => 0.42,
        };
        self.defenders[i].state = DefenderState::Grip {
            tackle,
            offset: away * distance,
        };
        self.defenders[i].touched = true;
        self.contact = true;
        self.gain_focus(self.setup.raiders.other().index(), 0.35);
        let shove = if tackle == Tackle::Dash {
            let side = if self.raider.pos.x.abs() > 1.2 {
                self.raider.pos.x.signum()
            } else {
                dir.x.signum()
            };
            vec2(side * 4.6 + dir.x * 1.6, dir.y * 1.2)
        } else {
            dir * 1.4
        };
        self.raider.state = match self.raider.state {
            RaiderState::Held { t, shove: old } => RaiderState::Held {
                t,
                shove: old + shove * 0.6,
            },
            RaiderState::Free | RaiderState::Reaching { .. } | RaiderState::Dodging { .. } => {
                self.beat = 0.0;
                self.raider.fight = 1.0;
                RaiderState::Held { t: 0.0, shove }
            }
        };
    }

    fn struggle(&mut self, input: Input, t: f32, shove: Vec2, dt: f32, events: &mut Vec<Event>) {
        let power = athlete_of(self.setup.raiders, self.raider.player).power;
        let grips = self.grips() as f32;
        let zone = if self.raider_zone() { 0.7 } else { 0.0 };
        let level = if self.setup.seat == Seat::Raider {
            self.setup.level.grip()
        } else {
            1.0
        };
        let hard_grip = level * if self.defence_zone() { 1.35 } else { 1.0 };
        let mut shove = shove * (1.0 - (2.6 * dt).min(1.0));
        if input.act.is_some() {
            let clean = self.beat_error() < 0.2;
            events.push(Event::Beat { clean });
            if clean {
                shove += vec2(input.steer.x * 0.5, -1.15) * power;
                self.raider.fight = (self.raider.fight + 0.05).min(1.0);
            } else {
                self.raider.fight -= 0.05;
            }
        }
        let drive = (1.55 * power + zone - 0.72 * grips * hard_grip).max(-0.9);
        self.raider.fight -= dt * (0.08 + 0.17 * grips * hard_grip) / power;
        self.raider.vel = vec2(input.steer.x * 0.5, -drive) + shove;
        self.raider.facing = (self.raider.facing + vec2(0.0, -1.0) * 5.0 * dt).normalize_or_zero();
        self.raider.state = RaiderState::Held { t: t + dt, shove };
    }

    fn resolve_grips(&mut self, events: &mut Vec<Event>) {
        let RaiderState::Held { t, .. } = self.raider.state else {
            return;
        };
        if t < 0.35 || self.grips() >= MAX_GRIPS {
            return;
        }
        let joiner = (0..self.defenders.len()).find(|&i| {
            let d = &self.defenders[i];
            d.ready() && d.cooldown <= 0.0 && d.pos.distance(self.raider.pos) < 0.95
        });
        if let Some(i) = joiner {
            let dir = toward(self.defenders[i].pos, self.raider.pos);
            let tackle = if i % 2 == 0 {
                Tackle::Waist
            } else {
                Tackle::Ankle
            };
            self.grab(i, tackle, dir);
            for d in &mut self.defenders {
                d.cooldown = d.cooldown.max(0.3);
            }
            events.push(Event::PiledOn { defender: i });
        }
    }

    pub fn defence_pulse(&mut self) -> Option<Event> {
        let RaiderState::Held { t, shove } = self.raider.state else {
            return None;
        };
        let clean = self.beat_error() < 0.2;
        if clean {
            self.raider.fight -= 0.11;
            self.raider.state = RaiderState::Held {
                t,
                shove: shove + vec2(0.0, 0.9),
            };
        }
        Some(Event::Beat { clean })
    }

    fn judge(&mut self, events: &mut Vec<Event>) {
        let held = matches!(self.raider.state, RaiderState::Held { .. });
        let line = if held { LINE_REACH } else { 0.0 };
        let r = &self.raider;
        let ending = if self.entered && r.pos.y <= line {
            Some(Ending::ReachedHome)
        } else if r.pos.x.abs() > self.side_limit() || r.pos.y > mat::HALF_LENGTH {
            Some(Ending::SteppedOut)
        } else if held && r.fight <= 0.0 {
            Some(Ending::Tackled)
        } else if self.clock <= 0.0 {
            Some(Ending::LostBreath)
        } else {
            None
        };
        if let Some(ending) = ending {
            self.ending = Some(ending);
            events.push(Event::Ended(ending));
        }
    }

    /// Where defender `i` stands in the open semicircle before anyone commits.
    pub(crate) fn post(&self, i: usize) -> Vec2 {
        let count = self.defenders.len();
        let along = if count == 1 {
            0.0
        } else {
            i as f32 / (count - 1) as f32 * 2.0 - 1.0
        };
        let width = 3.35 * (count as f32 / SQUAD as f32).max(0.45);
        vec2(along * width, 5.7 - along * along * 1.0)
    }
}
