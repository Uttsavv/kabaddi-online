use crate::kinds::*;
use crate::math::*;
use crate::sense::in_sight;
use crate::tune::{Level, T, TICK};
use crate::world::*;

const BUSY: [Plan; 3] = [Plan::Close, Plan::Feint, Plan::Commit];

impl World {
    fn level(&self) -> &'static Level {
        static LEVELS: [Level; 3] = T.levels;
        &LEVELS[self.config.difficulty as usize]
    }

    /// What a defender believes is true now: an old look, carried forward as well as his level allows.
    fn reckon(&self, ago: u8, level: &Level) -> Glimpse {
        let mut g = *self.glimpse(ago);
        g.pos += g.vel * (ago as f32 * TICK * level.lead);
        g
    }

    /// Once a touch is owed, the men nearest the midline stop circling and stand in the way home.
    fn guards_home(&self, i: usize, g: &Glimpse, level: &Level) -> bool {
        let want = if self.tags == 0 || g.pos.x < 2.0 { 0.0 } else { libm::roundf(level.coordination * self.active() as f32 * 0.4) };
        let nearer = self.defenders().filter(|&j| j != i && self.p[j].active() && (self.p[j].pos.x, j) < (self.p[i].pos.x, i)).count();
        (nearer as f32) < want
    }

    fn robots_ready(&self, i: usize) -> bool {
        let p = &self.p[i];
        p.active() && !p.human && p.act == Act::Move && p.brain.plan == Plan::Stalk
    }

    /// How good a moment this is for defender `i` to go.
    fn chance_for(&self, i: usize, g: &Glimpse) -> f32 {
        let p = &self.p[i];
        let person = T.person(p.temper);
        let gap = p.pos - g.pos;
        let dist = gap.len();
        if dist > 4.6 {
            return -9.0;
        }
        let hidden = !in_sight(g.yaw, gap);
        let inward = ramp(g.pos.x, 0.8, 2.5);
        let hide = if hidden { 0.7 + 0.5 * person.creep } else { 0.0 };
        let gate = if g.vel.x < -1.5 && gap.x < 0.3 { 0.9 } else { 0.0 };
        gate + hide + p.brain.nerve * 0.6 + person.aggression * 0.4 + g.open * (0.5 + person.patience * 0.6) - (dist - 1.8).max(0.0) * 0.45 + inward * 0.2
    }
}

impl Sim {
    /// The bench's shared mind: spacing, and who goes when.
    pub(crate) fn squad_think(&mut self, dt: f32) {
        if self.phase != Phase::Raid {
            return;
        }
        self.assign_arc(dt);
        let level = self.level();
        let g = self.reckon(level.reaction_ticks, level);
        let hard = self.config.difficulty as usize as f32 * 0.5;
        let s = &mut self.w.squad;
        s.cool = (s.cool - dt).max(0.0);
        if self.r().act == Act::Struggle {
            self.pile_in(level, dt);
            return;
        }
        self.squad.join_t = level.join_delay;
        self.hotheads(&g, dt);
        let busy = self.defenders().any(|i| BUSY.contains(&self.p[i].brain.plan) || matches!(self.p[i].act, Act::Windup | Act::Tackle));
        let fleeing = g.vel.x < -2.0 && self.tags > 0;
        let going = self.defenders().filter(|&i| BUSY.contains(&self.p[i].brain.plan)).count();
        if busy && !(fleeing && (going as f32) < 1.0 + 2.0 * level.coordination) {
            return;
        }
        let late = 1.0 - ramp(self.breath, 2.0, 9.0);
        let deep = ramp(g.pos.x, 0.3, 3.0);
        let stand = if self.last_stand() { 0.35 } else { 0.0 };
        let crowd = self.defenders().filter(|&i| self.p[i].active() && (self.p[i].pos - g.pos).len() < 2.9).count() as f32;
        let gain = level.heat * (0.3 + crowd * 0.32 + deep * 0.75 + late * 0.8 + stand) + g.open * (0.8 + hard) + if fleeing { 1.2 + 1.6 * level.coordination } else { 0.0 };
        self.squad.heat += gain * dt * if self.awake() { 0.5 } else { 1.0 };
        let ripe = self.squad.heat > self.squad.trigger && (self.squad.cool == 0.0 || fleeing || g.open > 0.8 && hard > 0.4);
        if ripe && g.pos.x > 0.35 {
            self.call_play(&g, level);
        }
    }

    fn call_play(&mut self, g: &Glimpse, level: &Level) {
        let mut lead = None;
        let mut top = -1.0;
        for i in self.defenders() {
            if self.robots_ready(i) {
                let noise = self.rng.unit() * (1.2 - level.coordination);
                let s = self.chance_for(i, g) + noise;
                if s > top {
                    top = s;
                    lead = Some(i);
                }
            }
        }
        let Some(lead) = lead else {
            return;
        };
        let together = self.rng.chance(level.coordination);
        let trick = level.feint * (0.6 + 0.8 * T.person(self.p[lead].temper).feint);
        let early = self.time < T.opening && g.pos.x < T.court.baulk;
        let shallow = (g.pos.x < T.shallow || early) && self.tags == 0 && g.open < 0.5;
        let bait = self.rng.chance(if shallow { T.probe_feint } else { trick }) && g.open < 0.5;
        let together = together && !shallow;
        self.send(lead, if bait { Plan::Feint } else { Plan::Close }, 0.0);
        if together {
            let from = (self.p[lead].pos - g.pos).yaw();
            let mut second = None;
            let mut best = -1.0;
            for i in self.defenders() {
                if i != lead && self.robots_ready(i) {
                    let spread = wrap((self.p[i].pos - g.pos).yaw() - from).abs();
                    let s = self.chance_for(i, g) + ramp(spread, 0.5, 1.8) * 0.8;
                    if s > best {
                        best = s;
                        second = Some(i);
                    }
                }
            }
            if let Some(second) = second {
                let beat = if bait { self.rng.range(0.12, 0.3) } else { self.rng.range(0.05, 0.5) };
                self.send(second, Plan::Close, beat);
                if self.rng.chance(level.coordination * level.coordination * 0.45) {
                    let third = self.defenders().filter(|&i| self.robots_ready(i)).min_by(|&a, &b| {
                        let d = |i: usize| (self.p[i].pos - g.pos).len();
                        d(a).total_cmp(&d(b))
                    });
                    if let Some(third) = third {
                        self.send(third, Plan::Close, beat + 0.35);
                    }
                }
            }
        }
        let gap = self.w.rng.range(level.gap[0], level.gap[1]);
        let squad = &mut self.w.squad;
        squad.heat = 0.0;
        squad.cool = gap;
        squad.trigger = self.w.rng.range(0.45, 1.0);
    }

    fn send(&mut self, i: usize, plan: Plan, delay: f32) {
        let b = &mut self.p[i].brain;
        b.plan = plan;
        b.plan_t = 0.0;
        b.delay = delay;
        b.press = false;
        b.decided = false;
    }

    /// Some people cannot wait for the call.
    fn hotheads(&mut self, g: &Glimpse, dt: f32) {
        for i in self.defenders() {
            let person = T.person(self.p[i].temper);
            if person.solo > 0.0 && self.time > T.rash && self.robots_ready(i) && (self.p[i].pos - g.pos).len() < 3.2 && g.pos.x > 0.4 && self.rng.chance(person.solo * dt) {
                self.send(i, Plan::Close, 0.0);
            }
        }
    }

    fn pile_in(&mut self, level: &Level, dt: f32) {
        self.squad.join_t -= dt;
        if self.squad.join_t > 0.0 {
            return;
        }
        let at = self.r().pos;
        let going = self.defenders().filter(|&i| self.p[i].act == Act::Hold || BUSY.contains(&self.p[i].brain.plan)).count();
        if going >= T.max_holders as usize {
            return;
        }
        let next = self.defenders().filter(|&i| self.robots_ready(i)).min_by(|&a, &b| {
            let d = |i: usize| (self.p[i].pos - at).len();
            d(a).total_cmp(&d(b))
        });
        if let Some(i) = next {
            self.send(i, Plan::Close, 0.0);
        }
        self.squad.join_t = level.join_delay * self.w.rng.range(0.7, 1.4);
    }

    /// Hands out places on the arc by current bearing, so nobody has to run through a team mate.
    fn assign_arc(&mut self, dt: f32) {
        self.squad.sort_t -= dt;
        if self.squad.sort_t > 0.0 {
            return;
        }
        self.squad.sort_t = 0.22;
        let at = self.r().pos;
        let mut order = [(0.0f32, 0usize); TEAM];
        let mut n = 0;
        for i in self.defenders() {
            if self.p[i].active() {
                order[n] = ((self.p[i].pos - at).yaw(), i);
                n += 1;
            }
        }
        order[..n].sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        // Once he has touched someone the bag closes behind him, wherever he stands.
        let depth = ramp(at.x, 0.7, if self.tags > 0 { 1.8 } else { 2.9 });
        let half = lerp(1.05, 2.7, depth) * if n < 4 { 0.8 } else { 1.0 };
        let line = self.side_line() - 0.4;
        let cut = |room: f32| if room < 2.6 { libm::asinf(sat(room.max(0.0) / 2.6)).min(half) } else { half };
        let (up, down) = (cut(line - at.z), cut(line + at.z));
        let hi = (up + (half - down) * 0.5).min(if up < half { up } else { 3.0 });
        let lo = -(down + (half - up) * 0.5).min(if down < half { down } else { 3.0 });
        for (k, &(_, i)) in order[..n].iter().enumerate() {
            self.p[i].brain.angle = if n == 1 { (lo + hi) * 0.5 } else { lerp(lo, hi, k as f32 / (n - 1) as f32) };
        }
    }

    pub(crate) fn shake_nerves(&mut self, near: usize) {
        let at = self.p[near].pos;
        self.squad.heat += 0.4 * self.level().coordination;
        for i in self.defenders() {
            if i != near && (self.p[i].pos - at).len() < 3.0 {
                self.p[i].brain.nerve = (self.p[i].brain.nerve - 0.3).max(0.0);
            }
        }
    }

    pub(crate) fn defender_think(&mut self, i: usize, dt: f32) -> Input {
        if !self.p[i].active() || self.phase != Phase::Raid {
            return Input::default();
        }
        let level = self.level();
        let person = T.person(self.p[i].temper);
        let wits = if matches!(person.patience, p if p > 0.8) { 0 } else { (i % 3) as u8 };
        let g = self.reckon(level.reaction_ticks + wits, level);
        let me = self.p[i];
        let gap = me.pos - g.pos;
        let dist = gap.len();
        let hidden = !in_sight(g.yaw, gap);
        let stared = !hidden && wrap(gap.yaw() - g.yaw).abs() < 0.45;
        let calm = if self.last_stand() { 1.0 } else { person.nerve * lerp(level.nerve, 1.0, 0.3) };
        let scare = if g.act == Act::Charge && !hidden { 0.9 * (0.4 + g.charge) } else { 0.0 } + if stared && dist < 2.4 { 0.35 } else { 0.0 };
        {
            let w = &mut self.w;
            let b = &mut w.p[i].brain;
            b.plan_t += dt;
            b.nerve = toward(b.nerve, calm, 0.3 * dt);
            b.nerve = (b.nerve - scare * dt).max(0.0);
            b.sway += dt * (4.5 + (i % 4) as f32 * 0.7);
            b.jab_t -= dt;
            if b.jab_t < -0.26 {
                b.jab_t = w.rng.range(0.7, 2.4) * (1.6 - b.nerve * 0.6);
            }
            b.jab = if b.jab_t < 0.0 { 1.0 } else { 0.0 };
        }
        match self.p[i].brain.plan {
            Plan::Close | Plan::Feint => self.press_home(i, &g, level, dt),
            Plan::Commit => self.see_it_through(i, &g, level),
            Plan::Recoil => {
                let p = &mut self.p[i];
                p.intent = toward(p.intent, 0.1, 2.0 * dt);
                if p.brain.plan_t > 0.45 {
                    p.brain.plan = Plan::Stalk;
                }
                Input { stick: gap.norm_or(v2(1.0, 0.0)) * if dist < 3.2 { 0.8 } else { 0.0 }, ..Input::default() }
            }
            Plan::Stalk => self.stalk(i, &g, dt),
        }
    }

    fn stalk(&mut self, i: usize, g: &Glimpse, dt: f32) -> Input {
        let me = self.p[i];
        let level = self.level();
        let person = T.person(me.temper);
        let b = me.brain;
        let gap = me.pos - g.pos;
        let dist = gap.len();
        let hidden = !in_sight(g.yaw, gap);
        let fleeing = g.vel.x < -2.2;
        let closing = (g.vel - me.vel).dot(gap.norm_or(V2::ZERO));
        let hunted = !hidden && (g.act == Act::Strike && dist < 2.8 || dist < 2.95 && closing > 2.5);
        if hunted && !b.decided {
            self.p[i].brain.decided = true;
            if self.rng.chance(level.evade * (0.6 + 0.6 * person.patience)) && me.stamina > 0.4 {
                let side = gap.right().norm_or(v2(0.0, 1.0)) * if i.is_multiple_of(2) { 1.0 } else { -1.0 };
                return Input { stick: (gap.norm_or(side) + side * 0.6).norm_or(side), evade: !me.was_evade, ..Input::default() };
            }
        } else if dist > 3.1 {
            self.p[i].brain.decided = false;
        }
        let fear = 1.0 - b.nerve;
        let mut radius = lerp(T.far_radius, T.near_radius, ramp(g.pos.x, 0.0, 2.6)) + person.radius + fear * 0.55;
        radius += sin(b.sway) * 0.16 - b.jab * 0.6 * b.nerve;
        if g.act == Act::Charge && !hidden {
            radius += T.charge_fear * (0.35 + g.charge);
        }
        let front = ramp(b.angle.abs(), 1.7, 0.9);
        radius += 0.45 * front;
        if hidden && b.nerve > 0.25 {
            radius = lerp(radius, T.creep_radius, person.creep * (0.5 + 0.5 * b.nerve));
        }
        if self.awake() {
            radius += 0.7;
        }
        radius -= 0.5 * (1.0 - ramp(self.breath, 2.0, 8.0));
        let mut angle = b.angle + sin(b.sway * 0.31 + i as f32) * 0.12;
        if g.act == Act::Charge && !hidden {
            let off = wrap(gap.yaw() - g.yaw);
            angle += off.signum() * 0.5 * (1.0 - off.abs() / PI);
        }
        let centre = g.pos + g.vel * if hunted { 0.3 } else { 0.1 };
        let mut to = v2(centre.x.max(1.1), centre.z * ramp(centre.x, -1.4, 1.0).max(0.4)) + V2::from_yaw(angle) * radius;
        if fleeing {
            to = if me.pos.x < g.pos.x - 0.4 {
                v2((g.pos.x - 1.7).max(0.7), lerp(me.pos.z, g.pos.z + g.vel.z * 0.3, 0.75))
            } else {
                g.pos + g.vel * 0.35 + v2(0.7, (me.pos.z - g.pos.z).clamp(-0.8, 0.8))
            };
        }
        if !fleeing && self.guards_home(i, g, level) {
            let side = (me.pos.z - g.pos.z).clamp(-0.9, 0.9);
            to = v2((g.pos.x - 2.5).max(0.9), g.pos.z * 0.75 + side);
        }
        let line = self.side_line() - 0.45;
        to = v2(to.x.clamp(0.6, T.court.half_length - 0.45), to.z.clamp(-line, line));
        let err = to - me.pos;
        let creeping = hidden && !fleeing && dist > radius;
        let pace = if creeping { 0.6 } else { 1.0 };
        let mut stick = (err * 2.6).clamp_len(pace) - me.vel * 0.05;
        if err.len() < 0.12 {
            stick = V2::ZERO;
        }
        let mood = 0.1 + 0.3 * b.nerve * ramp(dist, 4.2, 2.2) + b.jab * 0.22 * b.nerve + if hidden { 0.18 * person.creep } else { 0.0 };
        let p = &mut self.p[i];
        p.intent = toward(p.intent, mood, 1.6 * dt);
        Input { stick, ..Input::default() }
    }

    fn press_home(&mut self, i: usize, g: &Glimpse, level: &Level, dt: f32) -> Input {
        let me = self.p[i];
        let feint = me.brain.plan == Plan::Feint;
        if me.brain.delay > 0.0 {
            let input = self.stalk(i, g, dt);
            let p = &mut self.p[i];
            p.brain.delay -= dt;
            p.brain.plan_t = 0.0;
            p.intent = toward(p.intent, 0.65, 2.5 * dt);
            return input;
        }
        if matches!(me.act, Act::Windup) {
            let error = self.rng.signed() * level.aim_error;
            let spoil = self.rng.range(0.45, 0.65);
            let b = &mut self.p[i].brain;
            b.plan = Plan::Commit;
            b.plan_t = 0.0;
            b.aim = v2(error, 0.0);
            b.cancel_at = if feint { me.act_span * spoil } else { 0.0 };
            return self.see_it_through(i, g, level);
        }
        let gap = g.pos - me.pos;
        let dist = gap.len();
        let held = self.r().act == Act::Struggle;
        let person = T.person(me.temper);
        let leap = person.favourite == Some(TackleKind::Dash) || g.vel.x < -2.5 && me.pos.x > g.pos.x;
        let want = if leap { 2.75 } else { 1.7 } * self.stand_range() + if feint { 0.95 } else { 0.0 } - if held { 0.25 } else { 0.0 };
        let closing = g.vel.dot(-gap.norm_or(V2::ZERO)).max(0.0) * level.windup * 0.6;
        let ready = dist < want + closing;
        let lost = me.brain.plan_t > T.close_time || self.p[i].brain.nerve < 0.12 && !held;
        let p = &mut self.p[i];
        p.intent = toward(p.intent, 0.92, 2.6 * dt);
        if lost {
            p.brain.plan = Plan::Recoil;
            p.brain.plan_t = 0.0;
            return Input::default();
        }
        Input { stick: gap.norm_or(V2::ZERO), attack: ready && !me.was_attack, ..Input::default() }
    }

    fn see_it_through(&mut self, i: usize, g: &Glimpse, level: &Level) -> Input {
        let me = self.p[i];
        match me.act {
            Act::Windup => {
                let hold = T.hold(me.tackle);
                let left = (me.act_span - me.act_t).max(0.0);
                let gap = g.pos - me.pos;
                let travel = (gap.len() - hold.reach).max(0.0) / hold.speed;
                let to = g.pos + g.vel * ((left + travel) * level.lead) - me.pos;
                let aim = V2::from_yaw(to.yaw() + me.brain.aim.x);
                let far = left < 0.06 && to.len() > hold.range + 1.1;
                let cancel = me.brain.cancel_at > 0.0 && me.act_t > me.brain.cancel_at || far;
                if cancel {
                    return Input { stick: -aim, evade: !me.was_evade, ..Input::default() };
                }
                Input { stick: aim, ..Input::default() }
            }
            Act::Tackle | Act::Whiff | Act::Hold => Input::default(),
            _ => {
                let b = &mut self.p[i].brain;
                b.plan = Plan::Recoil;
                b.plan_t = 0.0;
                Input::default()
            }
        }
    }
}
