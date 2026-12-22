use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

const START: [V2; TEAM] = [v2(3.7, -3.3), v2(4.4, -2.4), v2(4.9, -1.2), v2(5.2, 0.0), v2(4.9, 1.2), v2(4.4, 2.4), v2(3.7, 3.3)];
const HOME: [V2; TEAM] = [v2(-3.0, -3.0), v2(-3.9, -2.0), v2(-4.6, -1.0), v2(-5.0, 0.0), v2(-4.6, 1.0), v2(-3.9, 2.0), v2(-3.0, 3.0)];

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
        w.phantom_rest = 0.0;
        w.doubted = false;
        w.breath = T.breath;
        w.danger = 0.0;
        w.threat = V2::ZERO;
        w.threat_t = 0.0;
        w.baulk = false;
        w.bonus = false;
        w.strays = 0;
        w.lobbies = false;
        w.crossed = false;
        w.tags = 0;
        w.dashes = 0;
        w.alarmed = false;
        w.chain = 0;
        w.chain_t = 0.0;
        w.grip = 0.0;
        w.points = 0;
        w.stood = false;
        w.rally_t = 0.0;
        w.do_or_die = w.empties[side as usize] >= 2;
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
            let mut p = Player { id: old.id, side: old.side, slot: old.slot, temper: old.temper, stamina: 1.0, target: NOBODY, on_mat: here, raider: raids, ..Player::default() };
            let attack = s == side as usize;
            (p.pos, p.yaw) = match (raids, here, attack) {
                (true, ..) => (v2(-1.4, 0.0), 0.0),
                (_, true, true) => (HOME[spread], 0.0),
                (_, true, false) => (START[spread], PI),
                (_, false, _) => (v2((1.4 + k as f32 * 0.8) * if attack { -1.0 } else { 1.0 }, 6.4), -PI * 0.5),
            };
            p.go(if here { Act::Ready } else { Act::Bench });
            p.brain.nerve = T.person(p.temper).nerve;
            p.brain.sway = w.rng.range(0.0, TAU);
            p.brain.jab_t = w.rng.range(0.3, 1.8);
            w.p[i] = p;
        }
        w.bonus_open = w.active() >= 6;
        w.squad = Squad { trigger: 0.35, cool: 0.0, ..Squad::default() };
        let r = *w.r();
        w.seen = [Glimpse { pos: r.pos, ..Glimpse::default() }; MEMORY];
        self.pilot_reset();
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
            Phase::Result if self.phase_t >= T.result => {
                if self.config.mode == Mode::Raid || self.raid_no >= self.raids() {
                    self.phase = Phase::Over;
                } else {
                    let next = 1 - self.raiding;
                    self.begin_raid(next);
                }
            }
            _ => {}
        }
    }

    fn raid_rules(&mut self, dt: f32, lead_dt: f32) {
        self.chain_t = (self.chain_t - dt).max(0.0);
        if self.chain_t == 0.0 {
            self.chain = 0;
        }
        let r = *self.r();
        self.phantom_rest = (self.phantom_rest - dt).max(0.0);
        let held = matches!(r.act, Act::Struggle);
        let hurry = if self.rally_t > 0.0 {
            T.rally_burn
        } else if self.stood {
            T.stand_burn
        } else {
            1.0
        };
        let burn = if self.phantom > 0 {
            0.0
        } else if r.act == Act::Charge || r.charging {
            T.charge_burn
        } else if self.awake() {
            T.awake_burn
        } else if held {
            T.held_burn
        } else {
            1.0
        };
        self.breath = (self.breath - burn * hurry * lead_dt).max(0.0);

        if !self.crossed && r.pos.x > 0.15 {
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

        let line = self.side_line();
        for i in self.defenders() {
            let p = &mut self.p[i];
            let out = p.pos.z.abs() > line || p.pos.x < 0.0 || p.pos.x > T.court.half_length;
            if p.active() && p.act != Act::Hold && out {
                p.spent = true;
                p.live = false;
                p.intent = 0.0;
                p.go(Act::Dejected);
                if !p.touched {
                    self.strays |= 1 << (i % TEAM);
                }
            }
        }

        let home = if held { r.pos.x <= T.reach_line } else { r.pos.x <= 0.12 };
        let scored = self.tags > 0 || self.bonus || self.strays != 0;
        // Stepping back before he has tested anyone only resets the approach.
        if self.crossed && home && !scored && !self.baulk {
            self.crossed = false;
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
        } else if r.pos.z.abs() > line || r.pos.x.abs() > T.court.half_length {
            self.end_raid(Outcome::Out);
        } else if self.breath <= 0.0 {
            self.end_raid(if held { Outcome::Caught } else { Outcome::Breathless });
        } else {
            self.doubt(held);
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
        }
    }

    fn end_raid(&mut self, outcome: Outcome) {
        let raid = self.raiding as usize;
        let defend = 1 - raid;
        let stand = self.active() <= T.last_stand as usize;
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
        let won = matches!(outcome, Outcome::Escape | Outcome::Empty);
        w.points = if won { raid_points } else { defend_points };
        let side = if won { raid } else { defend } as u8;
        w.phase = Phase::Result;
        w.phase_t = 0.0;
        w.phantom = 0;
        w.threat = V2::ZERO;
        if matches!(outcome, Outcome::Escape | Outcome::Caught) {
            w.slow = T.finish_ticks;
            w.slow_flow = T.finish_flow;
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
                    p.go(Act::Down);
                    p.act_span = T.down_time;
                }
            } else if !matches!(p.act, Act::Blown | Act::Down | Act::Rise) {
                p.go(if outcome == Outcome::Empty { Act::Move } else { mood });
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
fn spread(rank: usize, total: usize) -> usize {
    const TABLE: [[usize; 7]; 7] =
        [[3, 3, 3, 3, 3, 3, 3], [1, 5, 3, 3, 3, 3, 3], [0, 3, 6, 3, 3, 3, 3], [0, 2, 4, 6, 3, 3, 3], [0, 2, 3, 4, 6, 3, 3], [0, 1, 2, 4, 5, 6, 3], [0, 1, 2, 3, 4, 5, 6]];
    TABLE[total.clamp(1, 7) - 1][rank.min(6)]
}
