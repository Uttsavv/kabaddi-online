use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

const HOME: [V2; TEAM] = [v2(-3.6, 3.6), v2(-4.8, 2.4), v2(-5.6, 1.2), v2(-6.0, 0.0), v2(-5.6, -1.2), v2(-4.8, -2.4), v2(-3.6, -3.6)];
/// Slots from the best raider to the last one anybody would send, and how many of them take turns.
const RAIDERS: [usize; TEAM] = [3, 1, 5, 4, 2, 0, 6];
const REGULARS: usize = 4;
/// Rest bench beside the court for those who are out.
const BENCH: f32 = 7.4;

impl World {
    pub(crate) fn send_off(&mut self, side: usize, slot: i8) {
        let n = self.out_count[side] as usize;
        if n < TEAM && !self.outs[side][..n].contains(&slot) {
            self.outs[side][n] = slot;
            self.out_count[side] += 1;
        }
    }

    fn revive(&mut self, side: usize, count: u8) {
        let back = count.min(self.out_count[side]) as usize;
        self.outs[side].rotate_left(back);
        self.out_count[side] -= back as u8;
        let left = self.out_count[side] as usize;
        self.outs[side][left..].fill(NOBODY);
    }

    /// The one who was chosen, or else the best on the mat, taking turns when nobody was chosen.
    fn pick_raider(&mut self, side: usize) -> usize {
        let mat = self.mat(side);
        let on = |slot: usize| mat >> slot & 1 == 1;
        let best = RAIDERS.into_iter().find(|&k| on(k)).unwrap_or(0);
        if let Some(slot) = (self.config.captain[side] as usize).checked_sub(1) {
            return if on(slot) { slot } else { best };
        }
        let turn = self.next_raider[side] as usize;
        let Some(k) = (turn..turn + REGULARS).find(|&k| on(RAIDERS[k % REGULARS])) else {
            return best;
        };
        self.next_raider[side] = ((k + 1) % REGULARS) as u8;
        RAIDERS[k % REGULARS]
    }

    fn all_out(&mut self, side: usize) -> bool {
        let out = self.out_count[side] as usize == TEAM;
        if out {
            self.revive(side, TEAM as u8);
        }
        out
    }
}

impl Sim {
    pub(crate) fn begin_raid(&mut self, side: u8) {
        let w = &mut self.w;
        w.raiding = side;
        w.raid_no += 1;
        w.phase = Phase::Intro;
        w.phase_t = 0.0;
        w.time = 0.0;
        w.flow = 1.0;
        w.pace = 1.0;
        w.stop = 0;
        w.slow = 0;
        w.lesson = Lesson::Wait;
        w.breath = T.breath;
        w.danger = 0.0;
        w.threat = V2::ZERO;
        w.threat_t = 0.0;
        w.baulk = false;
        w.bonus = false;
        w.bonus_t = 0.0;
        w.strays = 0;
        w.lobbies = false;
        w.crossed = false;
        w.deepest = 0.0;
        w.tags = 0;
        w.hands = 0;
        w.grip = 0.0;
        w.points = 0;
        w.do_or_die = w.empties[side as usize] >= 2;
        let mats = [w.mat(0), w.mat(1)];
        let on = |s: usize, slot: usize| mats[s] >> slot & 1 == 1;
        let slot = if w.config.mode == Mode::Match {
            w.pick_raider(side as usize)
        } else {
            (0..TEAM).map(|k| (w.next_raider[side as usize] as usize + k) % TEAM).find(|&k| on(side as usize, k)).unwrap_or(0)
        };
        w.raider = (side as usize * TEAM + slot) as u8;
        for i in 0..PLAYERS {
            let (s, k) = (i / TEAM, i % TEAM);
            let rank = (0..k).filter(|&j| on(s, j)).count();
            let total = (0..TEAM).filter(|&j| on(s, j)).count();
            let old = w.p[i];
            let attack = s == side as usize;
            let mut p = Player {
                id: old.id,
                side: old.side,
                slot: old.slot,
                role: if on(s, k) && !attack { role(rank, total) } else { Role::from_code(k as u8) },
                link: NOBODY,
                stamina: 1.0,
                target: NOBODY,
                on_mat: on(s, k),
                raider: i == w.raider as usize,
                human: old.human,
                ..Player::default()
            };
            (p.pos, p.yaw) = match (p.raider, p.on_mat, attack) {
                (true, ..) => (v2(-1.4, 0.0), 0.0),
                (_, true, true) => (HOME[k], 0.0),
                (_, true, false) => (V2::ZERO, PI),
                (_, false, _) => (v2((1.6 + k as f32 * 0.8) * if attack { -1.0 } else { 1.0 }, BENCH), -PI * 0.5),
            };
            p.go(if p.on_mat { Act::Ready } else { Act::Bench });
            p.brain.sway = w.rng.range(0.0, TAU);
            w.p[i] = p;
        }
        w.bonus_open = w.active() >= 6;
        w.few = w.active() <= T.super_tackle as usize;
        let start = v2(0.5, 0.0);
        for i in w.defenders() {
            if w.p[i].on_mat {
                w.p[i].pos = w.place(w.p[i].role, start);
            }
        }
        w.squad = Squad { lead: NOBODY, mate: NOBODY, anchor: start, way: 1.0, ..Squad::default() };
        let r = *w.r();
        w.seen = [Glimpse { pos: r.pos, ..Glimpse::default() }; MEMORY];
        self.pilot_reset(slot);
    }

    pub(crate) fn touch(&mut self, i: usize) {
        self.lobbies = true;
        if !self.p[i].touched {
            self.p[i].touched = true;
            self.tags += 1;
        }
    }

    pub(crate) fn rules_step(&mut self, lead_dt: f32) {
        match self.phase {
            Phase::Intro if self.phase_t >= T.intro => {
                self.phase = Phase::Raid;
                self.phase_t = 0.0;
                self.time = 0.0;
                self.rm().go(Act::Move);
                for i in self.defenders() {
                    if self.p[i].on_mat {
                        self.p[i].go(Act::Move);
                    }
                }
            }
            Phase::Raid => {
                self.clock = (self.clock - lead_dt).max(0.0);
                self.raid_rules(lead_dt);
            }
            Phase::Result => {
                let span = match (self.interval, self.earned && self.config.mode == Mode::Match) {
                    (true, _) => T.half_time,
                    (_, true) => T.result_earned,
                    _ => T.result,
                };
                let listening = self.config.mode == Mode::Match && (self.interval || self.phase_t > T.result_skip);
                for p in self.p.iter_mut().filter(|p| listening && p.human && p.buf_touch == T.buffer_ticks) {
                    p.ready = true;
                }
                // Nobody is hurried on by somebody else's thumb.
                let mut people = self.p.iter().filter(|p| p.human).peekable();
                let hurried = people.peek().is_some() && people.all(|p| p.ready);
                if self.phase_t >= span || hurried {
                    self.next_raid();
                }
            }
            _ => {}
        }
    }

    fn next_raid(&mut self) {
        let other = 1 - self.raiding;
        let level = self.score[0] == self.score[1];
        let more = match (self.config.mode, self.config.half) {
            (Mode::Match, 0) => self.raid_no < self.raids(),
            (Mode::Match, _) if self.extra > 0 => self.extra % 2 == 1 || level && self.extra < T.extra,
            (Mode::Match, _) if self.clock > 0.0 => true,
            (Mode::Match, _) if self.half_no == 1 => {
                if self.interval {
                    self.interval = false;
                    self.half_no = 2;
                    self.clock = self.config.half as f32;
                    self.turned = true;
                    self.begin_raid(1 - self.config.side.min(1));
                } else {
                    self.interval = true;
                    self.phase_t = 0.0;
                    for p in &mut self.p {
                        p.ready = false;
                    }
                }
                return;
            }
            (Mode::Match, _) => level,
            _ => false,
        };
        if !more {
            self.phase = Phase::Over;
            return;
        }
        if self.config.half > 0 && self.clock <= 0.0 && self.half_no == 2 {
            self.extra += 1;
        }
        self.begin_raid(other);
    }

    fn raid_rules(&mut self, lead_dt: f32) {
        let r = *self.r();
        let held = r.act == Act::Struggle;
        let guided = self.guided();
        if !guided || self.lesson == Lesson::Home {
            self.breath = (self.breath - lead_dt).max(0.0);
        }
        self.deepest = self.deepest.max(r.pos.x);
        if !self.crossed && r.pos.x > 0.15 {
            self.crossed = true;
            self.note(EventKind::CrossedMidline);
        }
        // One foot over the line, the other in the air.
        if !self.baulk && r.pos.x > T.court.baulk - T.foot {
            self.baulk = true;
            self.note(EventKind::Baulk);
        }
        if !self.bonus && self.bonus_open && self.tags == 0 && r.pos.x > T.court.bonus && r.act == Act::Move && !r.running {
            self.bonus_t += lead_dt;
        }
        if !self.bonus && self.bonus_t > T.bonus_hold {
            self.bonus = true;
            self.note(EventKind::Bonus);
        }

        let line = self.side_line();
        for i in self.defenders() {
            let p = &mut self.p[i];
            if p.active() && p.act != Act::Hold && (p.pos.z.abs() > line || p.pos.x < 0.0 || p.pos.x > T.court.half_length) {
                let dir = p.dir;
                p.stand_down(dir);
                if !p.touched {
                    self.strays |= 1 << (i % TEAM);
                }
            }
        }

        let home = r.pos.x <= if held { T.reach_line } else { 0.12 };
        let scored = self.stake() > 0;
        if self.crossed && home && !scored && !self.baulk && self.deepest < 1.2 {
            // A step over and back at the start only resets the approach.
            self.crossed = false;
        } else if self.crossed && home {
            self.note(EventKind::CrossedMidline);
            self.end_raid(match (scored, self.baulk && !self.do_or_die) {
                (true, _) => Outcome::Escape,
                (false, true) => Outcome::Empty,
                (false, false) => Outcome::Out,
            });
        } else if held && self.grip >= 1.0 {
            self.end_raid(Outcome::Caught);
        } else if r.pos.z.abs() > line || r.pos.x.abs() > T.court.half_length {
            self.end_raid(if held { Outcome::Caught } else { Outcome::Out });
        } else if self.breath <= 0.0 {
            self.end_raid(if held { Outcome::Caught } else { Outcome::Breathless });
        }
    }

    fn end_raid(&mut self, outcome: Outcome) {
        let raid = self.raiding as usize;
        let defend = 1 - raid;
        let stand = self.few;
        let strays = self.strays.count_ones() as u8;
        let bonus = self.bonus as u8;
        let w = &mut self.w;
        for i in w.defenders() {
            if w.strays >> (i % TEAM) & 1 == 1 || outcome == Outcome::Escape && w.p[i].touched {
                w.send_off(defend, (i % TEAM) as i8);
            }
        }
        w.revive(raid, strays);
        let mut raid_points = strays + bonus;
        let mut defend_points = 0;
        match outcome {
            Outcome::Escape => {
                raid_points += w.tags;
                w.revive(raid, w.tags);
            }
            Outcome::Empty => {}
            _ => {
                w.send_off(raid, w.raider as i8 % TEAM as i8);
                w.revive(defend, 1);
                defend_points += 1 + (outcome == Outcome::Caught && stand) as u8;
            }
        }
        let super_raid = outcome == Outcome::Escape && raid_points >= 3;
        let super_tackle = outcome == Outcome::Caught && stand;
        let (defend_out, raid_out) = (w.all_out(defend), w.all_out(raid));
        raid_points += 2 * defend_out as u8;
        defend_points += 2 * raid_out as u8;
        w.empties[raid] = if outcome == Outcome::Empty { w.empties[raid] + 1 } else { 0 };
        w.score[raid] = w.score[raid].saturating_add(raid_points);
        w.score[defend] = w.score[defend].saturating_add(defend_points);
        w.outcome = outcome;
        let won = matches!(outcome, Outcome::Escape | Outcome::Empty);
        w.points = if won { raid_points } else { defend_points };
        let side = if won { raid } else { defend } as u8;
        w.phase = Phase::Result;
        w.phase_t = 0.0;
        w.threat = V2::ZERO;
        w.slow = 0;
        w.earned = super_raid || super_tackle || raid_out || defend_out;
        if super_raid || super_tackle {
            w.slow = T.finish_ticks;
            w.slow_flow = T.finish_flow;
            w.slow_pace = T.finish_flow;
        }
        for i in 0..PLAYERS {
            let p = &mut w.p[i];
            if !p.on_mat {
                continue;
            }
            p.intent = 0.0;
            p.live = false;
            let happy = p.side == side && outcome != Outcome::Empty;
            let mood = if happy { Act::Celebrate } else { Act::Dejected };
            if i == w.raider as usize {
                p.go(if outcome == Outcome::Caught { Act::Pinned } else { mood });
            } else if p.act == Act::Hold {
                if won {
                    p.start(Act::Down, T.sprawl_time, 0.0);
                }
            } else if !matches!(p.act, Act::Down | Act::Rise | Act::Touched) {
                p.go(if outcome == Outcome::Empty { Act::Move } else { mood });
            }
        }
        let e = Event { kind: EventKind::RaidEnd, actor: w.raider as i8, target: NOBODY, outcome, count: w.points, side, super_raid, super_tackle, ..Event::default() };
        self.emit(e);
    }
}

/// The place of the n-th of `total` men: a thinned team keeps its corners, and its chains as long as it can.
fn role(rank: usize, total: usize) -> Role {
    use Role::*;
    const TABLE: [[Role; 7]; 7] = [
        [Centre; 7],
        [CornerL, CornerR, Centre, Centre, Centre, Centre, Centre],
        [CornerL, Centre, CornerR, Centre, Centre, Centre, Centre],
        [CornerL, CoverL, CoverR, CornerR, Centre, Centre, Centre],
        [CornerL, InL, Centre, InR, CornerR, Centre, Centre],
        [CornerL, InL, CoverL, CoverR, InR, CornerR, Centre],
        [CornerL, InL, CoverL, Centre, CoverR, InR, CornerR],
    ];
    TABLE[total.clamp(1, 7) - 1][rank.min(6)]
}
