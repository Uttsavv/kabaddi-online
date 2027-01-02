use crate::kinds::*;
use crate::math::*;
use crate::rules::{START, spread};
use crate::sense::in_sight;
use crate::tune::{Level, T, TICK, shared};
use crate::world::*;

/// How wide the line-up stands, from the middle to the last man.
const WING: f32 = START[TEAM - 1].z;

const BUSY: [Plan; 3] = [Plan::Close, Plan::Feint, Plan::Commit];

/// Having tried and missed, a man with nothing to lose does not back away.
fn after_miss(p: &Player, held: bool) -> Plan {
    if p.touched || held { Plan::Stalk } else { Plan::Recoil }
}

impl World {
    pub(crate) fn level(&self) -> &'static Level {
        shared().level(self.difficulty())
    }

    /// What a defender believes is true now: an old look, carried forward as well as his level allows.
    fn reckon(&self, ago: u8, level: &Level) -> Glimpse {
        let mut g = *self.glimpse(ago);
        g.pos += g.vel * (ago as f32 * TICK * level.lead);
        g
    }

    /// Once a touch is owed, the men nearest the midline stop circling and stand across the way home, each in his own lane.
    fn guard_lane(&self, i: usize, g: &Glimpse, level: &Level) -> Option<f32> {
        if self.tags == 0 || g.pos.x < 1.3 || self.p[i].human {
            return None;
        }
        let want = (level.guards as usize + (self.tags > 2) as usize).min(self.active().div_ceil(2));
        let guard = |a: usize| {
            let nearer = self.defenders().filter(|&j| j != a && self.p[j].active() && !self.p[j].human && (self.p[j].pos.x, j) < (self.p[a].pos.x, a)).count();
            self.p[a].active() && !self.p[a].human && nearer < want
        };
        if !guard(i) {
            return None;
        }
        let z = |a: usize| (self.p[a].pos.z, a);
        let rank = self.defenders().filter(|&j| j != i && guard(j) && z(j) < z(i)).count();
        Some((rank as f32 - (want as f32 - 1.0) * 0.5) * 1.9)
    }

    /// A person is steering one of the defenders, so the rest play to him.
    fn led(&self) -> Option<usize> {
        self.defenders().find(|&i| self.p[i].human && self.p[i].active())
    }

    /// 0 in open mat, 1 when his back is against a line.
    fn trapped(&self, g: &Glimpse) -> f32 {
        ramp(self.side_line() - g.pos.z.abs(), T.trap_room + 0.4, 0.3)
    }

    pub(crate) fn robots_ready(&self, i: usize) -> bool {
        let p = &self.p[i];
        p.active() && !p.human && p.act == Act::Move && p.brain.plan == Plan::Stalk
    }

    /// How good a moment this is for defender `i` to go.
    pub(crate) fn chance_for(&self, i: usize, g: &Glimpse) -> f32 {
        let p = &self.p[i];
        let person = T.person(p.temper);
        let gap = p.pos - g.pos;
        let dist = gap.len();
        if dist > 4.6 {
            return -9.0;
        }
        let hidden = !in_sight(g.yaw, gap);
        let inward = ramp(g.pos.x, 0.8, 2.5);
        let shut = if self.side_line() - g.pos.z.abs() < T.trap_room && gap.z * g.pos.z < 0.0 { 0.6 } else { 0.0 };
        let hide = if hidden { 0.7 + 0.5 * person.creep } else { 0.0 };
        let gate = if g.vel.x < -1.5 && gap.x < 0.3 { 0.9 } else { 0.0 };
        gate + shut + hide + p.brain.nerve * 0.6 + person.aggression * 0.4 + g.open * (0.5 + person.patience * 0.6) - (dist - 1.8).max(0.0) * 0.45 + inward * 0.2
    }
}

impl World {
    /// The set-up the state of the match asks for. A raider who must score is made to come in deep; a side that
    /// is behind near the end goes out to win the ball back early, and one that is ahead gives him nothing.
    fn called_for(&self, side: usize) -> Option<Guard> {
        let lead = self.score[side] as i32 - self.score[1 - side] as i32;
        let late = self.config.mode == Mode::Match && self.raid_no + T.late_raids > self.raids();
        match (self.do_or_die, late, lead) {
            (true, ..) | (_, true, 4..) => Some(Guard::Deep),
            (_, true, ..=-4) => Some(Guard::High),
            _ => None,
        }
    }

    /// A different set-up from this side's last, once there are enough men to make one.
    pub(crate) fn next_guard(&mut self, side: usize) -> Squad {
        let called = self.called_for(side);
        let last = self.guards[side];
        let full = TEAM - self.out_count[side] as usize >= 5 && self.raid_no > 2;
        let pick = (self.rng.unit() * 3.0) as usize;
        let guard = [Guard::Even, Guard::High, Guard::Deep, Guard::Loaded].into_iter().filter(|&g| g != last).nth(pick).filter(|_| full).unwrap_or_default();
        let guard = called.unwrap_or(guard);
        self.guards[side] = guard;
        let thin = if self.rng.chance(0.5) { 1.0 } else { -1.0 };
        Squad { trigger: 0.35, guard, thin, pairs: [NOBODY; TEAM], ..Squad::default() }
    }
}

impl Squad {
    fn depth(&self) -> f32 {
        match self.guard {
            Guard::High => -T.guard_shift,
            Guard::Deep => T.guard_shift,
            _ => 0.0,
        }
    }

    /// Where a place in the even line moves to in this set-up. A crowded side stands in two rows.
    pub(crate) fn stance(&self, at: V2, rank: usize) -> V2 {
        let loaded = self.guard == Guard::Loaded;
        let z = if loaded { self.load(at.z * self.thin / WING) * self.thin * WING } else { at.z };
        let row = if loaded && rank % 2 == 1 { 0.3 } else { 0.0 };
        v2((at.x + self.depth() + row).min(T.court.half_length - 0.6), z)
    }

    /// Slides everyone but the last man on the thin side across. -1 to 1, the thin side positive.
    fn load(&self, share: f32) -> f32 {
        if share > 0.95 { share } else { lerp(-1.0, 1.0, (share + 1.0) * 0.5 * T.guard_load) }
    }
}

impl Sim {
    /// The bench's shared mind: spacing, and who goes when.
    pub(crate) fn squad_think(&mut self, dt: f32) {
        self.keep_hands(dt);
        if !matches!(self.phase, Phase::Intro | Phase::Raid) {
            return;
        }
        self.assign_arc(dt);
        if self.phase == Phase::Intro {
            return;
        }
        let level = self.level();
        let g = self.reckon(level.reaction_ticks, level);
        let hard = match self.difficulty() {
            Difficulty::First | Difficulty::Easy => 0.0,
            Difficulty::Normal => 0.5,
            Difficulty::Hard => 1.0,
        };
        let s = &mut self.w.squad;
        s.cool = (s.cool - dt).max(0.0);
        s.turn_t = (s.turn_t - dt).max(0.0);
        s.trap_t = (s.trap_t - dt).max(0.0);
        if self.r().act == Act::Struggle {
            self.squad.quiet = 0.0;
            self.pile_in(level, dt);
            return;
        }
        let pressing =
            |p: &Player| matches!(p.act, Act::Windup | Act::Tackle) || matches!(p.brain.plan, Plan::Close | Plan::Feint) && p.brain.delay <= 0.0 && (p.pos - g.pos).len() < 2.8;
        let pressed = self.defenders().any(|i| self.p[i].active() && pressing(&self.p[i]));
        self.squad.quiet = if pressed || g.pos.x < 1.0 { 0.0 } else { self.squad.quiet + dt };
        let led = self.led();
        if let Some(lead) = led {
            self.follow(lead, &g, level);
        }
        self.squad.join_t = level.join_delay.min(T.first_join);
        self.hotheads(&g, dt);
        self.punish_the_feint(&g, level);
        self.punish_the_sprint(&g, level);
        let busy = self.defenders().any(|i| BUSY.contains(&self.p[i].brain.plan) || matches!(self.p[i].act, Act::Windup | Act::Tackle));
        let hunt = self.tags > 0;
        let fleeing = g.vel.x < -2.0 && hunt;
        let going = self.defenders().filter(|&i| BUSY.contains(&self.p[i].brain.plan)).count();
        if busy && !(hunt && (going as f32) < 1.0 + 2.0 * level.coordination) {
            return;
        }
        let late = 1.0 - ramp(self.breath, 2.0, 9.0);
        let rush = if self.tags == 0 && g.pos.x > 2.4 && g.vel.x > 2.5 { 2.0 } else { 0.0 };
        let deep = ramp(g.pos.x, 0.3, 3.0);
        let stand = if self.fired_up() { 0.35 } else { 0.0 };
        let trap = self.trapped(&g);
        let idle = ramp(self.squad.quiet, level.lull * 0.4, level.lull);
        let crowd = self.defenders().filter(|&i| self.p[i].active() && (self.p[i].pos - g.pos).len() < 2.9).count() as f32;
        let gain = level.heat * (0.3 + crowd * 0.32 + deep * 0.75 + late * 0.8 + stand + trap * 0.9 + rush)
            + g.open * (0.8 + hard)
            + if fleeing { 1.2 + 1.6 * level.coordination } else { 0.0 }
            + 3.0 * idle;
        let mood = match self.squad.guard {
            Guard::High => T.guard_press,
            Guard::Deep if g.vel.x > -0.5 && self.tags == 0 => 1.0 / T.guard_press,
            _ => 1.0,
        };
        let gain = gain * mood * if self.tags == 0 { T.untested } else { 1.0 } * (1.0 + T.anger * self.tags as f32);
        self.squad.heat += gain * dt * if self.awake() && !self.stood { 0.6 } else { 1.0 } * if led.is_some() { 0.6 } else { 1.0 };
        let ripe = self.squad.heat > self.squad.trigger && (self.squad.cool == 0.0 || idle >= 1.0 || fleeing || g.open > 0.8 && hard > 0.4);
        // Nobody leaves the line to chase a man who is not really in yet.
        if ripe && (g.pos.x > 1.4 || g.pos.x > 0.35 && self.tags > 0) {
            self.call_play(&g, level);
        }
    }

    fn call_play(&mut self, g: &Glimpse, level: &Level) {
        let shut = (level.coordination + T.trap_chain * self.trapped(g)) * T.chain_play;
        if (self.tags > 0 || g.pos.x > T.shallow)
            && self.rng.chance(shut)
            && let Some((i, j)) = self.best_pair(g)
        {
            self.send(i, Plan::Close, 0.0);
            self.send(j, Plan::Close, 0.0);
            self.rest_after_call(level);
            return;
        }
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
        let together = self.w.rng.chance((level.coordination + T.anger * 0.6 * self.w.tags as f32).min(0.97));
        let restless = self.squad.quiet >= level.lull * 0.9;
        let trick = level.feint * (0.6 + 0.8 * T.person(self.p[lead].temper).feint);
        let early = self.time < T.opening && g.pos.x < T.court.baulk;
        let shallow = (g.pos.x < T.shallow || early) && self.tags == 0 && g.open < 0.5;
        let easy = matches!(self.difficulty(), Difficulty::First | Difficulty::Easy);
        let bait = self.rng.chance(if shallow || restless && easy { T.probe_feint } else { trick }) && g.open < 0.5;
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
        self.rest_after_call(level);
    }

    fn rest_after_call(&mut self, level: &Level) {
        let gap = self.w.rng.range(level.gap[0], level.gap[1]) / (1.0 + T.anger * self.tags as f32);
        let squad = &mut self.w.squad;
        squad.heat = 0.0;
        squad.cool = gap;
        squad.trigger = self.w.rng.range(0.45, 1.0);
    }

    /// When the man they play for goes, the two best placed go with him.
    fn follow(&mut self, lead: usize, g: &Glimpse, level: &Level) {
        let me = self.p[lead];
        let gone = me.act == Act::Tackle || me.act == Act::Windup && me.open_coil && me.charge > 0.5;
        if !gone || (me.pos - g.pos).len() > 4.4 {
            return;
        }
        let going = self.defenders().filter(|&i| i != lead && BUSY.contains(&self.p[i].brain.plan)).count();
        let join = if self.difficulty() == Difficulty::First { 1 } else { 2 };
        for k in going..join {
            let next = self.defenders().filter(|&i| self.robots_ready(i)).max_by(|&a, &b| self.chance_for(a, g).total_cmp(&self.chance_for(b, g)));
            if let Some(i) = next {
                self.send(i, Plan::Close, level.join_delay * 0.3 * k as f32);
            }
        }
    }

    pub(crate) fn send(&mut self, i: usize, plan: Plan, delay: f32) {
        let b = &mut self.p[i].brain;
        b.plan = plan;
        b.plan_t = 0.0;
        b.delay = delay;
        b.press = false;
        b.decided = false;
    }

    /// Some people cannot wait for the call.
    fn hotheads(&mut self, g: &Glimpse, dt: f32) {
        if self.difficulty() == Difficulty::First {
            return;
        }
        for i in self.defenders() {
            let person = T.person(self.p[i].temper);
            if person.solo > 0.0 && self.time > T.rash && self.robots_ready(i) && (self.p[i].pos - g.pos).len() < 3.2 && g.pos.x > 1.6 && self.rng.chance(person.solo * dt) {
                self.send(i, Plan::Close, 0.0);
            }
        }
    }

    /// An arm left out too long is an invitation to whoever it is not pointed at.
    fn punish_the_feint(&mut self, g: &Glimpse, level: &Level) {
        if g.act != Act::Feint || g.charge < 0.95 || self.alarmed || g.pos.x < 0.4 {
            return;
        }
        self.alarmed = true;
        if !self.rng.chance(level.pounce) {
            return;
        }
        let side = self.defenders().filter(|&i| self.robots_ready(i)).map(|i| {
            let gap = self.p[i].pos - g.pos;
            (gap.len() + if wrap(gap.yaw() - g.yaw).abs() < 0.55 { 2.0 } else { 0.0 }, i)
        });
        if let Some((_, i)) = side.min_by(|a, b| a.0.total_cmp(&b.0)).filter(|n| n.0 < 4.8) {
            self.p[i].brain.nerve = 1.0;
            self.send(i, Plan::Close, 0.0);
        }
    }

    /// A man who runs flat out for the bonus line has to turn, and two of them are waiting where he does.
    fn punish_the_sprint(&mut self, g: &Glimpse, level: &Level) {
        if self.sprinted || g.pos.x < T.sprint_depth || g.vel.x < T.sprint_speed || self.difficulty() == Difficulty::First {
            return;
        }
        self.sprinted = true;
        if !self.rng.chance(level.cutoff) {
            return;
        }
        for delay in [0.0, 0.22] {
            let next = self.defenders().filter(|&i| self.robots_ready(i)).min_by(|&a, &b| {
                let turn = v2(T.court.bonus, g.pos.z);
                (self.p[a].pos - turn).len().total_cmp(&(self.p[b].pos - turn).len())
            });
            if let Some(i) = next {
                self.p[i].brain.nerve = 1.0;
                self.send(i, Plan::Close, delay);
            }
        }
    }

    /// A person who gets hold of the raider has earned help, and it comes at a run.
    fn urgency(&self) -> f32 {
        if self.defenders().any(|i| self.p[i].human && self.p[i].act == Act::Hold) { T.rally } else { 1.0 }
    }

    /// Once he is down the nearest drop on him one after another, whoever is holding.
    fn heap_up(&mut self, dt: f32) {
        self.squad.heap_t = (self.squad.heap_t - dt).max(0.0);
        if self.low < T.heap_low || self.squad.heap_t > 0.0 || self.grip < T.heap_grip || self.heap() >= T.heap as usize {
            return;
        }
        let at = self.r().pos;
        let ahead = self.r().facing();
        let far = |i: usize| self.off_body(self.p[i].pos).len();
        let behind = |i: usize| (self.p[i].pos - at).norm_or(V2::ZERO).dot(ahead) < T.heap_side;
        let next = self.defenders().filter(|&i| self.robots_ready(i) && far(i) < T.heap_reach && behind(i)).min_by(|&a, &b| far(a).total_cmp(&far(b)));
        if let Some(i) = next {
            self.squad.heap_t = T.heap_gap;
            self.start_windup(i);
            self.p[i].heaped = true;
            self.send(i, Plan::Commit, 0.0);
        }
    }

    /// Where a man who already holds him stands, if it is on the way in from this side.
    fn in_the_way(&self, way: V2) -> Option<V2> {
        let bearing = |j: usize| (self.p[j].pos - self.r().pos).norm_or(V2::ZERO);
        self.defenders().filter(|&j| self.p[j].act == Act::Hold).map(bearing).find(|b| b.dot(way) > T.over_mate[1])
    }

    fn pile_in(&mut self, level: &Level, dt: f32) {
        self.heap_up(dt);
        // Nobody backs away from a man who is caught.
        for i in self.defenders() {
            let b = &mut self.p[i].brain;
            if b.plan == Plan::Recoil {
                b.plan = Plan::Stalk;
            }
        }
        self.squad.join_t = (self.squad.join_t - dt).min(level.join_delay * self.urgency());
        if self.squad.join_t > 0.0 {
            return;
        }
        let at = self.r().pos;
        let far = |i: usize| {
            let gap = self.p[i].pos - at;
            let way = gap.norm_or(V2::ZERO);
            let taken = self.in_the_way(way).is_some();
            let head = self.low > 0.0 && way.dot(self.r().facing()) > T.round_from;
            gap.len() + if head { T.round_cost } else { 0.0 } + if taken { T.over_mate[0] } else { 0.0 }
        };
        let by_reach = |a: &usize, b: &usize| far(*a).total_cmp(&far(*b));
        let going = self.defenders().filter(|&i| !self.p[i].heaped && (self.p[i].act == Act::Hold || BUSY.contains(&self.p[i].brain.plan))).count();
        let next = self.defenders().filter(|&i| self.robots_ready(i)).min_by(by_reach);
        // A man already beside the hold takes the place of one still running in.
        let runs = |&i: &usize| self.p[i].act == Act::Move && !self.p[i].human && self.p[i].brain.plan == Plan::Close;
        let last = self.defenders().filter(runs).max_by(by_reach).filter(|&l| next.is_some_and(|i| far(i) + T.take_place < far(l)));
        if going >= T.max_holders as usize {
            let Some(last) = last else { return };
            self.send(last, Plan::Stalk, 0.0);
        }
        if !self.dig_in()
            && let Some(i) = next
        {
            self.send(i, Plan::Close, 0.0);
        }
        self.squad.join_t = level.join_delay * self.w.rng.range(0.7, 1.4) * self.urgency();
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
        self.take_hands(&order[..n]);
        // Once he has touched someone the bag closes behind him, wherever he stands.
        let depth = ramp(at.x, 0.7, if self.tags > 0 { 1.8 } else { 2.9 });
        let half = lerp(1.05, 2.7, depth) * if n < 4 { 0.8 } else { 1.0 };
        let line = self.side_line() - 0.4;
        let cut = |room: f32| if room < 2.6 { libm::asinf(sat(room.max(0.0) / 2.6)).min(half) } else { half };
        let (up, down) = (cut(line - at.z), cut(line + at.z));
        let hi = (up + (half - down) * 0.5).min(if up < half { up } else { 3.0 });
        let lo = -(down + (half - up) * 0.5).min(if down < half { down } else { 3.0 });
        let crowded = n > 3 && (hi - lo) / (n as f32 - 1.0) < 0.42;
        // Partners stay within a hand of each other, and the space that saves goes between the pairs.
        let pairs = (1..n).filter(|&k| self.partner(order[k].1) == Some(order[k - 1].1)).count();
        let step = 2.0 / (n as f32 - 1.0).max(1.0);
        let hand = (2.0 * T.chain_len / T.near_radius / (hi - lo).max(0.1)).min(step);
        let loose = (2.0 - hand * pairs as f32) / (n as f32 - 1.0 - pairs as f32).max(1.0);
        let (mut even, mut group) = (-1.0, 0);
        for (k, &(_, i)) in order[..n].iter().enumerate() {
            if k > 0 {
                let paired = self.partner(i) == Some(order[k - 1].1);
                even += if paired { hand } else { loose };
                group += !paired as usize;
            }
            self.p[i].brain.row = if crowded && group % 2 == 1 { T.row_gap } else { 0.0 };
            self.p[i].brain.post = self.squad.stance(START[spread(k, n)], k);
            self.p[i].brain.angle = if n == 1 {
                (lo + hi) * 0.5
            } else {
                let (guard, thin) = (self.squad.guard, self.squad.thin);
                let share = if guard == Guard::Loaded { self.squad.load(even * thin) * thin } else { even };
                lerp(lo, hi, (share + 1.0) * 0.5)
            };
        }
    }

    /// A touch puts him out only if the raider gets home, so he goes straight for the hold and the rest come with him.
    pub(crate) fn rouse(&mut self, touched: usize) {
        let level = self.level();
        for i in self.defenders() {
            let b = &mut self.p[i].brain;
            b.nerve = 1.0;
            b.decided = false;
            if b.plan == Plan::Recoil {
                b.plan = Plan::Stalk;
            }
        }
        if self.robots_ready(touched) {
            self.send(touched, Plan::Close, level.reaction_ticks as f32 * TICK * 2.0);
        }
        self.squad.cool = 0.0;
        self.squad.trap_t = T.trap_time;
        self.squad.turn_t = self.squad.turn_t.min(level.second);
        self.spring(level);
    }

    /// The two men with the shortest way across his path home run to it, whatever they were doing.
    fn spring(&mut self, level: &Level) {
        let at = self.r().pos;
        for k in 0..2 {
            let next = self.defenders().filter(|&i| self.robots_ready(i) && !self.p[i].touched && self.p[i].pos.x < at.x + 1.2).min_by(|&a, &b| {
                let gate = v2((at.x - 1.8).max(0.6), at.z);
                (self.p[a].pos - gate).len().total_cmp(&(self.p[b].pos - gate).len())
            });
            if let Some(i) = next {
                self.send(i, Plan::Close, level.second * k as f32);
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
        let calm = if self.fired_up() { 1.0 } else { person.nerve * lerp(level.nerve, 1.0, 0.3) };
        let scare = if g.act == Act::Feint && !hidden { 0.4 * (0.4 + g.charge) } else { 0.0 } + if stared && dist < 2.4 { 0.35 } else { 0.0 };
        {
            let b = &mut self.p[i].brain;
            b.plan_t += dt;
            b.nerve = toward(b.nerve, calm, 0.3 * dt);
            b.nerve = (b.nerve - scare * dt).max(0.0);
        }
        let input = match self.p[i].brain.plan {
            Plan::Close | Plan::Feint => self.press_home(i, &g, level, dt),
            Plan::Commit => self.see_it_through(i, &g, level),
            Plan::Recoil => {
                let p = &mut self.p[i];
                p.intent = toward(p.intent, 0.1, 2.0 * dt);
                if p.brain.plan_t > 0.45 {
                    p.brain.plan = Plan::Stalk;
                }
                Input { stick: gap.norm_or(v2(1.0, 0.0)) * if dist < 3.6 { 1.0 } else { 0.0 }, ..Input::default() }
            }
            Plan::Stalk => self.stalk(i, &g, dt),
        };
        self.p[i].brain.stick = input.stick;
        input
    }

    /// Someone has him, so the rest run in and crowd round, low and facing him, ready for the next opening.
    fn crowd_round(&mut self, i: usize, dt: f32) -> Input {
        let me = self.p[i];
        let r = *self.r();
        let gap = me.pos - r.pos;
        let mut way = gap.norm_or(v2(1.0, 0.0));
        for j in self.defenders().filter(|&j| j != i && self.p[j].active()) {
            let apart = me.pos - self.p[j].pos;
            let near = (T.crowd_gap - apart.len()).max(0.0) / T.crowd_gap;
            way += apart.norm_or(v2(0.0, if i < j { -1.0 } else { 1.0 })) * near;
        }
        let mut angle = way.norm_or(v2(1.0, 0.0)).yaw();
        if r.human {
            angle = angle.clamp(-T.crowd_arc, T.crowd_arc);
        }
        let line = self.side_line() - 0.45;
        let out = V2::from_yaw(angle);
        let to = r.pos + out * T.crowd + r.facing() * (out.dot(r.facing()) * T.crowd_long * self.low);
        let to = v2(to.x.clamp(0.6, T.court.half_length - 0.45), to.z.clamp(-line, line));
        let err = to - me.pos;
        let settled = err.len() < if me.brain.settled { T.crowd_shift } else { T.reach_spot };
        let want = if settled { V2::ZERO } else { (err * T.crowd_ease).clamp_len(1.0) };
        let p = &mut self.p[i];
        p.intent = toward(p.intent, lerp(0.5, 0.2, ramp(err.len(), 0.4, 1.2)), 2.6 * dt);
        p.brain.settled = settled;
        p.brain.spot = to;
        p.brain.place = to;
        Input { stick: me.brain.stick + (want - me.brain.stick).clamp_len(T.crowd_turn * dt), ..Input::default() }
    }

    fn stalk(&mut self, i: usize, g: &Glimpse, dt: f32) -> Input {
        if self.r().act == Act::Struggle && self.held_t > T.crowd_react {
            return self.crowd_round(i, dt);
        }
        let me = self.p[i];
        let level = self.level();
        let person = T.person(me.temper);
        let b = me.brain;
        let gap = me.pos - g.pos;
        let dist = gap.len();
        let hidden = !in_sight(g.yaw, gap);
        let fleeing = g.vel.x < -2.2 && (self.tags > 0 && g.pos.x > 0.3 || g.pos.x > 2.2);
        let closing = (g.vel - me.vel).dot(gap.norm_or(V2::ZERO));
        if me.touched && self.robots_ready(i) && b.plan_t > level.join_delay {
            self.send(i, Plan::Close, 0.0);
        }
        let hunted = !me.touched && !hidden && (g.act == Act::Strike && dist < 2.5 || dist < 2.95 && closing > 2.5);
        // The man in his path sets himself for the catch instead of waiting for the call.
        if fleeing && self.tags > 0 && !b.decided && me.pos.x < g.pos.x - 0.6 && dist < 3.6 && (me.pos.z - g.pos.z).abs() < 1.9 && self.robots_ready(i) {
            self.p[i].brain.decided = true;
            if self.rng.chance(level.cutoff) {
                self.send(i, Plan::Close, 0.0);
            }
        }
        if dist > 3.1 {
            self.p[i].brain.decided = false;
        }
        let fear = 1.0 - b.nerve;
        let mut radius = lerp(T.far_radius, T.near_radius, ramp(g.pos.x, 0.0, 2.6)) + person.radius + fear * 0.55;
        radius += b.row;
        if g.act == Act::Feint && !hidden {
            radius += T.feint_fear * (0.35 + g.charge);
        }
        let front = ramp(b.angle.abs(), 1.7, 0.9);
        radius += 0.45 * front - 0.7 * (1.0 - front) * ramp(g.pos.x, 2.8, 4.6);
        if hidden && b.nerve > 0.25 {
            radius = lerp(radius, T.creep_radius, person.creep * (0.5 + 0.5 * b.nerve));
        }
        if self.awake() {
            radius += if self.stood { 0.3 } else { 1.0 };
        }
        radius -= 0.5 * self.trapped(g);
        // They close the net round the man they play for as he goes in.
        let front_man = self.defenders().filter(|&j| j != i && self.p[j].human).map(|j| (self.p[j].pos - g.pos).len()).fold(f32::MAX, f32::min);
        radius -= T.net * ramp(front_man, T.net_from[0], T.net_from[1]);
        radius -= 0.5 * (1.0 - ramp(self.breath, 2.0, 8.0));
        let mut angle = b.angle;
        if g.act == Act::Feint && !hidden {
            let off = wrap(gap.yaw() - g.yaw);
            angle += off.signum() * 0.5 * (1.0 - off.abs() / PI);
        }
        let centre = g.pos + g.vel * if hunted { 0.3 } else { 0.1 };
        let mut to = v2(centre.x.max(1.1), centre.z * ramp(centre.x, -1.4, 1.0).max(0.4)) + V2::from_yaw(angle) * radius;
        if fleeing {
            to = if me.pos.x < g.pos.x - 0.4 {
                v2((g.pos.x - 1.7).max(0.7), lerp(me.pos.z, g.pos.z + g.vel.z * 0.3, level.cutoff))
            } else {
                g.pos + g.vel * 0.35 + v2(0.7, (me.pos.z - g.pos.z).clamp(-T.chase_width, T.chase_width))
            };
        }
        if !fleeing && let Some(lane) = self.guard_lane(i, g, level) {
            to = v2((g.pos.x - 2.3).clamp(0.8, 2.6), g.pos.z * 0.8 + lane);
        } else if !fleeing && !me.touched && !hidden && dist < 3.3 && closing > 0.6 && front > 0.0 {
            // Give ground to a charge, and run round him rather than into a corner.
            let away = gap.norm_or(v2(1.0, 0.0));
            let pinned = ramp(T.court.half_length - me.pos.x, 1.5, 0.5).max(ramp(self.side_line() - me.pos.z.abs(), 1.4, 0.5));
            let open = v2(3.2, 0.0) - me.pos;
            let round = if away.right().dot(open) > 0.0 { away.right() } else { -away.right() };
            to = me.pos + (away * (1.0 - pinned) + round * (0.35 + pinned)) * 1.6;
        }
        // They hold their set-up and let him walk into it; the bag only closes behind a man who is properly in.
        let set = if self.tags == 0 && !fleeing && !hunted { ramp(g.pos.x, 2.6, 1.7) * ramp(g.vel.x, 4.4, 3.2) * ramp(front_man, T.back_up[0], T.back_up[1]) } else { 0.0 };
        let beat = self.time * 1.9 + me.slot as f32 * 0.5;
        let sway = v2(sin(beat * 0.7) * 0.6, sin(beat)) * T.guard_sway;
        to = to.lerp(b.post + v2(0.0, g.pos.z * T.guard_slide) + sway, set);
        // Bunched men fall to one strike, so they keep an arm's length and a half between them.
        let spacing = T.spacing - 0.45 * set;
        let partner = self.partner(i);
        for j in self.defenders() {
            let apart = me.pos - self.p[j].pos;
            let spacing = if partner == Some(j) { T.chain_len - 0.1 } else { spacing };
            if j != i && self.p[j].active() && apart.len() < spacing {
                to += apart.norm_or(v2(0.0, if i < j { -1.0 } else { 1.0 })) * ((spacing - apart.len()) * T.spacing_push);
            }
        }
        self.p[i].brain.place = to;
        if let Some(j) = partner {
            to = self.beside(i, j);
        }
        let line = self.side_line() - 0.45;
        to = v2(to.x.clamp(0.6, T.court.half_length - 0.45), to.z.clamp(-line, line));
        let ease = if fleeing || hunted { T.spot_snap } else { T.spot_ease };
        let spot = if b.plan_t < dt * 1.5 { to } else { b.spot + (to - b.spot) * (1.0 - libm::expf(-dt / ease)) };
        let err = spot - me.pos;
        let scramble = self.squad.trap_t > 0.0;
        let pace = if fleeing || me.touched || scramble { 1.0 } else { T.stalk_pace };
        let settled = !fleeing
            && err.len()
                < if !b.settled {
                    T.reach_spot
                } else if partner.is_some() {
                    T.chain_leave
                } else {
                    T.leave_spot
                };
        let want = if settled { V2::ZERO } else { (err * 1.5).clamp_len(pace) };
        let stick = b.stick + (want - b.stick).clamp_len(if fleeing || hunted || scramble { T.chase_shift } else { T.stalk_shift } * dt);
        let mood = 0.1 + 0.3 * b.nerve * ramp(dist, 4.2, 2.2) + if hidden { 0.18 * person.creep } else { 0.0 };
        let p = &mut self.p[i];
        p.intent = toward(p.intent, mood, 1.6 * dt);
        p.brain.settled = settled;
        p.brain.spot = spot;
        Input { stick, ..Input::default() }
    }

    /// Until it is his turn to go he does not run at the raider's shoulder: he falls back to where a dive can start.
    fn make_way(&mut self, i: usize, g: &Glimpse, dt: f32) -> Input {
        let input = self.stalk(i, g, dt);
        let gap = self.p[i].pos - self.r().pos;
        let near = ramp(gap.len(), T.give_way[0], T.give_way[1]);
        if self.r().act == Act::Struggle || near == 0.0 {
            return input;
        }
        Input { stick: input.stick.lerp(gap.norm_or(v2(1.0, 0.0)), near), ..input }
    }

    fn press_home(&mut self, i: usize, g: &Glimpse, level: &Level, dt: f32) -> Input {
        let me = self.p[i];
        let feint = me.brain.plan == Plan::Feint;
        if me.brain.delay > 0.0 {
            let input = self.make_way(i, g, dt);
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
        // A man who has backed out untested gets nobody on his doorstep to touch.
        if self.tags == 0 && g.pos.x < T.backed_out && self.r().act != Act::Struggle {
            let b = &mut self.p[i].brain;
            b.plan = Plan::Stalk;
            b.plan_t = 0.0;
            return self.stalk(i, g, dt);
        }
        let held = self.r().act == Act::Struggle;
        if let Some(stick) = self.wall(i, g) {
            let p = &mut self.p[i];
            p.intent = toward(p.intent, 0.8, 2.6 * dt);
            if p.brain.plan_t > T.close_time {
                p.brain.plan = after_miss(&me, held);
                p.brain.plan_t = 0.0;
            }
            return Input { stick, ..Input::default() };
        }
        let gap = g.pos - me.pos;
        let dist = gap.len();
        let person = T.person(me.temper);
        let leap = person.favourite == Some(TackleKind::Dash) || g.vel.x < -2.5 && me.pos.x > g.pos.x;
        let want = if leap { 2.75 } else { 1.7 } * self.stand_range() + if feint { 0.95 } else { 0.0 } - if held { 0.25 } else { 0.0 };
        let closing = g.vel.dot(-gap.norm_or(V2::ZERO)).max(0.0) * level.windup * 0.6;
        let ready = dist < want + closing;
        // One man goes at a time, so every warning can be read and answered.
        if ready && !held && self.squad.turn_t > 0.0 {
            return self.make_way(i, g, dt);
        }
        let lost = me.brain.plan_t > T.close_time || self.p[i].brain.nerve < 0.12 && !held;
        let p = &mut self.p[i];
        p.intent = toward(p.intent, 0.92, 2.6 * dt);
        if lost {
            p.brain.plan = after_miss(&me, held);
            p.brain.plan_t = 0.0;
            return Input::default();
        }
        let straight = gap.norm_or(V2::ZERO);
        // A man on the mat is taken by the legs, so whoever stands at his head runs round him first.
        let ahead = self.r().facing();
        if self.low > 0.5 && dist < T.round && straight.dot(ahead) < -T.round_from {
            let across = v2(-straight.z, straight.x);
            let way = if across.dot(ahead) > 0.0 { -across } else { across };
            return Input { stick: (way + straight * (dist - T.round * 0.75)).norm_or(way), ..Input::default() };
        }
        if held
            && me.brain.plan_t < T.go_round
            && (T.crowd..T.round).contains(&self.off_body(me.pos).len())
            && let Some(mate) = self.in_the_way(-straight)
        {
            let across = v2(-straight.z, straight.x);
            let way = if across.dot(mate) > 0.0 { -across } else { across };
            return Input { stick: (way + straight * (dist - T.round * 0.75)).norm_or(way), ..Input::default() };
        }
        Input { stick: straight, attack: ready && !me.was_attack, ..Input::default() }
    }

    fn see_it_through(&mut self, i: usize, g: &Glimpse, level: &Level) -> Input {
        let me = self.p[i];
        let held = self.r().act == Act::Struggle;
        match me.act {
            Act::Windup => {
                let hold = T.hold(me.tackle);
                let left = (me.act_span - me.act_t).max(0.0);
                let gap = g.pos - me.pos;
                let travel = (gap.len() - hold.reach).max(0.0) / hold.speed;
                let to = g.pos + g.vel * ((left + travel) * level.lead) - me.pos;
                let aim = V2::from_yaw(to.yaw() + me.brain.aim.x);
                let far = left < 0.06 && to.len() > hold.range + 1.1;
                if held {
                    // A man already caught calls for no bluff, and one out of reach only needs running to.
                    if far {
                        self.p[i].go(Act::Move);
                        self.send(i, Plan::Close, 0.0);
                    }
                    return Input { stick: aim, ..Input::default() };
                }
                let cancel = me.brain.cancel_at > 0.0 && me.act_t > me.brain.cancel_at || far;
                if cancel {
                    return Input { stick: -aim, evade: !me.was_evade, ..Input::default() };
                }
                Input { stick: aim, ..Input::default() }
            }
            Act::Tackle | Act::Whiff | Act::Hold => Input::default(),
            _ => {
                let b = &mut self.p[i].brain;
                b.plan = after_miss(&me, held);
                b.plan_t = 0.0;
                Input::default()
            }
        }
    }
}
