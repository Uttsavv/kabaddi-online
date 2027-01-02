use crate::kinds::*;
use crate::math::*;
use crate::raider::HOME_LINE;
use crate::tune::T;
use crate::world::*;

pub(crate) const START: [V2; TEAM] = [v2(4.9, -4.4), v2(5.8, -3.2), v2(6.6, -1.6), v2(7.0, 0.0), v2(6.6, 1.6), v2(5.8, 3.2), v2(4.9, 4.4)];
const WEDGE: [V2; TEAM] = [v2(1.0, -1.1), v2(0.0, 1.9), v2(-0.9, -0.8), v2(2.0, 0.0), v2(0.9, 1.0), v2(-0.1, -2.0), v2(-1.0, 0.7)];
const HOME: [V2; TEAM] = [v2(-3.6, -3.8), v2(-4.7, -2.6), v2(-5.6, -1.3), v2(-6.1, 0.0), v2(-5.6, 1.3), v2(-4.7, 2.6), v2(-3.6, 3.8)];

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
        w.phantom = 0;
        w.zone = 0;
        w.opening = 0;
        w.opened = false;
        w.broke = 0;
        w.broken = false;
        w.doubted = false;
        w.breath = T.breath;
        w.danger = 0.0;
        w.threat = V2::ZERO;
        w.threat_t = 0.0;
        w.baulk = false;
        w.deepest = 0.0;
        w.bonus = false;
        w.lobbies = false;
        w.dug_out = false;
        w.greets = NOBODY;
        w.climb = 0.0;
        w.crossed = false;
        w.tags = 0;
        w.feints = 0;
        w.alarmed = false;
        w.sprinted = false;
        w.chain = 0;
        w.chain_t = 0.0;
        w.grip = 0.0;
        w.low = 0.0;
        w.points = 0;
        w.stood = false;
        w.rally_t = 0.0;
        w.do_or_die = w.empties[side as usize] >= 2;
        w.squad = w.next_guard(1 - side as usize);
        let on = |w: &World, s: usize, slot: usize| !w.outs[s].contains(&(slot as i8));
        let mut slot = w.next_raider[side as usize] as usize;
        while !on(w, side as usize, slot) {
            slot = (slot + 1) % TEAM;
        }
        w.next_raider[side as usize] = ((slot + 1) % TEAM) as u8;
        w.raider = (side as usize * TEAM + slot) as u8;
        for i in 0..PLAYERS {
            let (s, k) = (i / TEAM, i % TEAM);
            let here = on(w, s, k);
            let rank = (0..k).filter(|&j| on(w, s, j)).count();
            let total = (0..TEAM).filter(|&j| on(w, s, j)).count();
            let spread = spread(rank, total);
            let raids = i == w.raider as usize;
            let old = w.p[i];
            let mut p = Player {
                id: old.id,
                side: old.side,
                slot: old.slot,
                temper: old.temper,
                stamina: 1.0,
                poise: 1.0,
                target: NOBODY,
                on_mat: here,
                raider: raids,
                ..Player::default()
            };
            let attack = s == side as usize;
            (p.pos, p.yaw) = match (raids, here, attack) {
                (true, ..) => (v2(-1.4, 0.0), 0.0),
                (_, true, true) => (HOME[spread], 0.0),
                (_, true, false) => (w.squad.stance(START[spread], rank), PI),
                (_, false, _) => (v2((1.4 + k as f32 * 0.8) * if attack { -1.0 } else { 1.0 }, T.court.half_width + 1.4), -PI * 0.5),
            };
            p.brain.post = p.pos;
            p.brain.place = p.pos;
            p.go(match (here, attack && !raids) {
                (false, _) => Act::Bench,
                (_, true) => Act::Watch,
                _ => Act::Ready,
            });
            p.brain.nerve = T.person(p.temper).nerve;
            w.p[i] = p;
        }
        w.bonus_open = w.active() >= 6;
        let r = *w.r();
        w.seen = [Glimpse { pos: r.pos, ..Glimpse::default() }; MEMORY];
        self.pilot_reset();
    }

    /// The whole winning team on the mat behind one man, the losers behind them. A drawn match lines up the first side.
    pub(crate) fn line_up(&mut self, winners: usize) {
        let level = self.score[0] == self.score[1];
        for (i, p) in self.p.iter_mut().enumerate() {
            let (side, slot) = (i / TEAM, i % TEAM);
            let won = side == winners;
            let old = *p;
            *p = Player {
                id: old.id,
                side: old.side,
                slot: old.slot,
                temper: old.temper,
                stamina: 1.0,
                poise: 1.0,
                target: NOBODY,
                on_mat: true,
                raider: old.raider,
                ..Player::default()
            };
            p.pos = if won { WEDGE[slot] } else { v2(-4.6, slot as f32 * 1.1 - 3.3) };
            p.yaw = if won { 0.0 } else { PI };
            p.go(match (level, won) {
                (true, _) => Act::Ready,
                (_, true) => Act::Celebrate,
                (_, false) => Act::Dejected,
            });
        }
    }

    pub(crate) fn touch(&mut self, i: usize) {
        self.lobbies = true;
        if !self.p[i].touched {
            self.p[i].touched = true;
            self.tags += 1;
        }
    }

    pub(crate) fn rules_step(&mut self, dt: f32, lead_dt: f32) {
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
            Phase::Raid => self.raid_rules(dt, lead_dt),
            Phase::Result if self.phase_t >= self.applause() || self.waved_on() => {
                if self.config.mode == Mode::Raid || self.raid_no >= self.raids() {
                    self.phase = Phase::Over;
                    if self.config.mode == Mode::Match {
                        self.line_up((self.score[1] > self.score[0]) as usize);
                    }
                } else {
                    let next = 1 - self.raiding;
                    self.begin_raid(next);
                }
            }
            Phase::Result if self.brought_down() => {
                let beat = |t: f32| libm::floorf((t - T.tackler_up) / T.peel) as i32;
                if beat(self.phase_t) > beat(self.phase_t - dt).max(-1) {
                    self.peel();
                }
            }
            _ => {}
        }
    }

    /// The raid ended with men on him, who have to get off him and let him up.
    fn brought_down(&self) -> bool {
        self.outcome == Outcome::Caught || self.outcome == Outcome::Out && matches!(self.r().act, Act::Pinned | Act::Rise)
    }

    /// A great raid or a last man's catch is worth a longer look.
    fn applause(&self) -> f32 {
        match self.outcome {
            Outcome::Empty => T.result_empty,
            _ if self.brought_down() || self.dug_out => T.result_caught,
            _ if self.points >= 3 => T.result_super,
            _ => T.result,
        }
    }

    /// A person who has seen enough presses on to the next raid.
    fn waved_on(&self) -> bool {
        self.phase_t > T.wave_on && self.p.iter().any(|p| p.human && (p.buf_attack == T.buffer_ticks || p.buf_evade == T.buffer_ticks))
    }

    /// The man who made the catch gets up to enjoy it, then whoever is most crowded where he lies, and the raider when nobody holds him.
    fn peel(&mut self) {
        let on = |i: &usize| self.p[*i].act == Act::Hold;
        let first = self.phase_t < T.tackler_up + T.peel;
        let crowd = |i: usize| self.defenders().filter(|j| *j != i && on(j)).map(|j| (T.crowded - (self.p[i].pos - self.p[j].pos).len()).max(0.0)).sum::<f32>();
        let due = |i: usize| if first { self.p[i].act_t } else { crowd(i) };
        let next = self.defenders().filter(on).max_by(|&a, &b| due(a).total_cmp(&due(b)));
        if next.is_none() && self.phase_t < T.beaten {
            return;
        }
        let i = next.unwrap_or(self.raider as usize);
        if matches!(self.p[i].act, Act::Hold | Act::Pinned) {
            self.p[i].start(Act::Rise, T.rise_time, 0.0);
        }
    }

    fn raid_rules(&mut self, dt: f32, lead_dt: f32) {
        self.chain_t = (self.chain_t - dt).max(0.0);
        if self.chain_t == 0.0 {
            self.chain = 0;
        }
        let r = *self.r();
        let held = matches!(r.act, Act::Struggle);
        let hurry = if self.rally_t > 0.0 {
            T.rally_burn
        } else if self.stood {
            T.stand_burn
        } else {
            1.0
        };
        let burn = if !self.crossed && self.time < T.count_from {
            0.0
        } else if self.zone > 0 {
            T.zone_burn
        } else if r.act == Act::Feint {
            T.feint_burn
        } else if self.awake() {
            T.awake_burn
        } else if held {
            T.held_burn
        } else {
            1.0
        };
        self.breath = (self.breath - burn * hurry * lead_dt).max(0.0);

        if !self.crossed && (r.pos.x > 0.15 || self.tags > 0) {
            self.crossed = true;
            self.note(EventKind::CrossedMidline);
        }
        if !self.baulk && r.pos.x > T.court.baulk {
            self.baulk = true;
            self.note(EventKind::Baulk);
        }
        if !self.bonus && self.bonus_open && self.tags == 0 && r.pos.x > T.court.bonus {
            self.bonus = true;
            self.note(EventKind::Bonus);
        }

        self.deepest = self.deepest.max(r.pos.x);
        let line = self.side_line();

        let home = if held { r.pos.x <= T.reach_line + (T.stretch + T.stretch_flat * self.flat) * self.low } else { r.pos.x <= HOME_LINE };
        let scored = self.tags > 0 || self.bonus;
        // Stepping back before he has tested anyone only resets the approach.
        if self.crossed && home && !scored && !self.baulk && !self.owes() {
            self.crossed = false;
            self.deepest = 0.0;
        } else if self.crossed && home {
            self.note(EventKind::CrossedMidline);
            let outcome = match (scored, self.baulk && !self.do_or_die) {
                (true, _) => Outcome::Escape,
                (false, true) => Outcome::Empty,
                (false, false) => Outcome::Out,
            };
            self.end_raid(outcome);
        } else if held && self.grip >= 1.0 {
            self.end_raid(Outcome::Caught);
        } else if (!held || self.dashed()) && (r.pos.z.abs() > line || r.pos.x.abs() > T.court.half_length) {
            self.end_raid(Outcome::Out);
        } else if self.breath <= 0.0 {
            self.end_raid(if held { Outcome::Caught } else { Outcome::Breathless });
        } else {
            self.doubt(held);
        }
    }

    /// A defender who steps over a line is out there and then, and the raiders have a point for it.
    pub(crate) fn stray(&mut self, i: usize) {
        let (raid, defend) = (self.raiding as usize, 1 - self.raiding as usize);
        let p = &mut self.p[i];
        p.on_mat = false;
        p.live = false;
        p.lean = 0.0;
        p.go(Act::Dejected);
        let pos = p.pos;
        self.send_off(defend, (i % TEAM) as i8);
        self.revive(raid, 1);
        self.score[raid] = self.score[raid].saturating_add(1);
        self.emit(Event { kind: EventKind::Stray, actor: i as i8, target: NOBODY, side: raid as u8, pos, ..Event::default() });
        if self.defenders().all(|j| !self.p[j].on_mat) {
            self.end_raid(Outcome::Escape);
        }
    }

    /// One short breath of slow motion when the last metre could go either way.
    fn doubt(&mut self, held: bool) {
        let r = self.r();
        if self.doubted || self.phantom > 0 || self.tags == 0 || !self.crossed || r.pos.x > T.doubt_line + if held { 0.5 } else { 0.0 } {
            return;
        }
        let chased = self.incoming().is_some_and(|t| t.eta < 0.28);
        let heading = r.vel.x < -0.3;
        if heading && (held && self.grip > 0.3 || chased || self.breath < 0.8) {
            self.doubted = true;
            self.slow = T.doubt_ticks;
            self.slow_flow = T.doubt_flow;
            self.slow_pace = T.lead_pace;
        }
    }

    fn end_raid(&mut self, outcome: Outcome) {
        let raid = self.raiding as usize;
        let defend = 1 - raid;
        let stand = self.active() <= T.last_stand as usize;
        let bonus = self.bonus as u8;
        let w = &mut self.w;
        for i in w.defenders() {
            if outcome == Outcome::Escape && w.p[i].touched {
                w.send_off(defend, (i % TEAM) as i8);
            }
        }
        let mut raid_points = bonus;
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
                w.meter[defend] = sat(w.meter[defend] + T.meter_catch);
                defend_points += 1 + (outcome == Outcome::Caught && stand) as u8;
            }
        }
        let super_raid = outcome == Outcome::Escape && raid_points >= 3;
        let super_tackle = outcome == Outcome::Caught && stand;
        if w.all_out(defend) {
            raid_points += 2;
        }
        if w.all_out(raid) {
            defend_points += 2;
        }
        w.empties[raid] = if outcome == Outcome::Empty { w.empties[raid] + 1 } else { 0 };
        w.score[raid] = w.score[raid].saturating_add(raid_points);
        w.score[defend] = w.score[defend].saturating_add(defend_points);
        w.outcome = outcome;
        w.dug_out = outcome == Outcome::Escape && w.low > 0.5;
        let won = matches!(outcome, Outcome::Escape | Outcome::Empty);
        w.points = if won { raid_points } else { defend_points };
        let side = if won { raid } else { defend } as u8;
        w.phase = Phase::Result;
        w.phase_t = 0.0;
        w.phantom = 0;
        w.zone = 0;
        w.opening = 0;
        w.broke = 0;
        w.threat = V2::ZERO;
        if matches!(outcome, Outcome::Escape | Outcome::Caught) {
            w.slow = T.finish_ticks;
            w.slow_flow = T.finish_flow;
            w.slow_pace = T.lead_pace;
        }
        if outcome == Outcome::Escape {
            w.come_home();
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
                p.go(match outcome {
                    Outcome::Caught => Act::Pinned,
                    Outcome::Out if p.act == Act::Struggle => Act::Pinned,
                    Outcome::Escape if w.dug_out => Act::Down,
                    Outcome::Escape => Act::Move,
                    _ => mood,
                });
            } else if p.act == Act::Hold {
                p.vel = V2::ZERO;
                if won {
                    p.go(Act::Down);
                    p.act_span = T.down_time;
                }
            } else if !matches!(p.act, Act::Blown | Act::Down | Act::Rise) {
                p.go(if outcome == Outcome::Empty || i as i8 == w.greets { Act::Move } else { mood });
            }
        }
        let e = Event { kind: EventKind::RaidEnd, actor: w.raider as i8, target: NOBODY, outcome, count: w.points, side, super_raid, super_tackle, ..Event::default() };
        if outcome == Outcome::Caught {
            self.hit_stop(T.stop_burst);
        }
        self.emit(e);
    }
}

/// Where the n-th of `total` stands so a thinned team still covers both corners first.
pub(crate) fn spread(rank: usize, total: usize) -> usize {
    const TABLE: [[usize; 7]; 7] =
        [[3, 3, 3, 3, 3, 3, 3], [1, 5, 3, 3, 3, 3, 3], [0, 3, 6, 3, 3, 3, 3], [0, 2, 4, 6, 3, 3, 3], [0, 2, 3, 4, 6, 3, 3], [0, 1, 2, 4, 5, 6, 3], [0, 1, 2, 3, 4, 5, 6]];
    TABLE[total.clamp(1, 7) - 1][rank.min(6)]
}
