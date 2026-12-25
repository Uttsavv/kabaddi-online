//! Defenders who take hands: who is paired with whom, when they let go, and what happens to a raider who runs into their arms.
use crate::kinds::*;
use crate::math::*;
use crate::tune::{T, TICK};
use crate::world::*;

/// Where along the joined arms he must be, so that a shoulder counts as a body and not as the chain.
const BETWEEN: core::ops::Range<f32> = 0.12..0.88;

/// Who is paired with whom is kept by slot in `Squad::pairs`; `Squad::apart` counts down until a man may take a hand again.
impl World {
    fn free_hand(&self, i: usize) -> bool {
        let p = &self.p[i];
        p.active() && !p.touched && matches!(p.act, Act::Move | Act::Ready) && (p.human || matches!(p.brain.plan, Plan::Stalk | Plan::Close))
    }

    /// The man `i` is paired with, whether or not their hands have met.
    pub(crate) fn partner(&self, i: usize) -> Option<usize> {
        if !self.defenders().contains(&i) {
            return None;
        }
        usize::try_from(self.squad.pairs[i % TEAM]).ok().map(|slot| self.defenders().start + slot)
    }

    /// The man whose hand `i` is holding.
    pub fn linked(&self, i: usize) -> Option<usize> {
        self.partner(i).filter(|&j| self.free_hand(i) && self.free_hand(j) && (self.p[i].pos - self.p[j].pos).len() < T.chain_reach)
    }

    /// The joined pair whose arms the raider meets if he goes `step` further, unless he goes round them.
    pub(crate) fn chain_across(&self, step: V2) -> Option<(usize, usize)> {
        let from = self.r().pos;
        self.defenders().filter_map(|i| self.linked(i).filter(|&j| i < j).map(|j| (i, j))).find(|&(i, j)| {
            let (a, b) = (self.p[i].pos, self.p[j].pos);
            let along = b - a;
            let across = along.right().norm_or(V2::ZERO);
            let (near, ahead) = ((from - a).dot(across), step.dot(across));
            let far = near + ahead + T.chain_thick * ahead.signum();
            let t = if ahead == 0.0 { return false } else { sat(-near / ahead) };
            near * ahead < 0.0 && near * far <= 0.0 && BETWEEN.contains(&((from + step * t - a).dot(along) / along.dot(along)))
        })
    }

    /// Where `i` stands so that he and `j` are a hand apart round the middle of their two places. A person is not asked to move.
    pub(crate) fn beside(&self, i: usize, j: usize) -> V2 {
        let (me, him) = (&self.p[i], &self.p[j]);
        let (from, half) = if him.human { (him.pos, 1.0) } else { (me.brain.place.lerp(him.brain.place, 0.5), 0.5) };
        let way = (me.brain.place - him.brain.place).clamp_len(1.0) + (me.pos - him.pos).clamp_len(1.0);
        from + way.norm_or(v2(0.0, if i < j { -1.0 } else { 1.0 })) * (T.chain_len * half)
    }

    /// The linked pair best placed to go for him together.
    pub(crate) fn best_pair(&self, g: &Glimpse) -> Option<(usize, usize)> {
        let ready = |i: usize| self.robots_ready(i);
        let pairs = self.defenders().filter_map(|i| self.linked(i).filter(|&j| i < j && ready(i) && ready(j)).map(|j| (i, j)));
        let worth = |&(i, j): &(usize, usize)| self.chance_for(i, g).min(self.chance_for(j, g));
        pairs.filter(|p| worth(p) > 0.0).max_by(|a, b| worth(a).total_cmp(&worth(b)))
    }

    /// Two linked men close on him as a wall, each to his own side, until they are near enough to let go and dive.
    pub(crate) fn wall(&self, i: usize, g: &Glimpse) -> Option<V2> {
        let j = self.linked(i).filter(|&j| self.p[j].brain.plan == Plan::Close)?;
        let (me, him) = (self.p[i].pos, self.p[j].pos);
        let way = g.pos - me.lerp(him, 0.5);
        if way.len() < T.chain_release || self.low > 0.0 {
            return None;
        }
        let across = way.norm_or(V2::ZERO).right();
        let side = if (me - him).dot(across) < 0.0 { -0.5 } else { 0.5 };
        Some((g.pos + g.vel * 0.2 + across * (side * T.chain_len) - me).norm_or(V2::ZERO))
    }

    fn part(&mut self, i: usize) {
        if let Some(j) = self.partner(i) {
            for k in [i % TEAM, j % TEAM] {
                self.squad.pairs[k] = NOBODY;
                self.squad.apart[k] = T.chain_again;
            }
        }
    }
}

impl Sim {
    /// Lets go of every hand that is needed for something else.
    pub(crate) fn keep_hands(&mut self, dt: f32) {
        for t in &mut self.squad.apart {
            *t = (*t - dt).max(0.0);
        }
        let held = matches!(self.r().act, Act::Struggle | Act::Pinned);
        for i in self.defenders() {
            if let Some(j) = self.partner(i)
                && (held || !self.free_hand(i) || !self.free_hand(j) || (self.p[i].pos - self.p[j].pos).len() > T.chain_snap)
            {
                self.w.part(i);
                self.follow_in(i, j);
                self.follow_in(j, i);
            }
        }
    }

    /// Whoever let go to dive at the raider has his partner right behind him.
    fn follow_in(&mut self, gone: usize, i: usize) {
        let together = if self.p[gone].human { 1.0 } else { self.level().coordination };
        if matches!(self.p[gone].act, Act::Tackle | Act::Hold) && self.robots_ready(i) && self.rng.chance(together) {
            self.send(i, Plan::Close, 0.0);
        }
    }

    /// Takes neighbours in the line two by two, corners first; the odd man stays loose in the middle.
    pub(crate) fn take_hands(&mut self, order: &[(f32, usize)]) {
        for k in 0..order.len() {
            if let Some(j) = self.partner(order[k].1) {
                let beside = |n: usize| order.get(n).is_some_and(|o| o.1 == j);
                if !beside(k + 1) && !(k > 0 && beside(k - 1)) {
                    self.w.part(order[k].1);
                }
            }
        }
        if matches!(self.r().act, Act::Struggle | Act::Pinned) {
            return;
        }
        let n = order.len();
        for k in 0..n.saturating_sub(1) {
            let at = if k % 2 == 0 { k / 2 } else { n - 2 - k / 2 };
            let (i, j) = (order[at].1, order[at + 1].1);
            let near = (self.p[i].pos - self.p[j].pos).len() < T.chain_call;
            let ready = |i: usize| self.free_hand(i) && self.p[i].brain.plan == Plan::Stalk && self.partner(i).is_none() && self.squad.apart[i % TEAM] == 0.0;
            if near && ready(i) && ready(j) {
                self.squad.pairs[i % TEAM] = (j % TEAM) as i8;
                self.squad.pairs[j % TEAM] = (i % TEAM) as i8;
            }
        }
    }

    /// Joined arms stop a man who runs into them. He can duck under them, leap over them or go round.
    pub(crate) fn chain_catch(&mut self) {
        let r = *self.r();
        if self.phase != Phase::Raid || matches!(r.act, Act::Struggle | Act::Pinned) {
            return;
        }
        let Some((i, j)) = self.chain_across(r.vel * TICK) else {
            return;
        };
        let slips = r.safe_t > 0.0 || matches!(r.act, Act::Dodge | Act::Leap);
        if slips || r.vel.len() < T.brush_speed || !self.braced(i) || !self.braced(j) {
            self.w.part(i);
            return;
        }
        let (i, j) = if (self.p[i].pos - r.pos).len() < (self.p[j].pos - r.pos).len() { (i, j) } else { (j, i) };
        self.w.part(i);
        self.walk_into(i);
        if !self.p[j].human {
            self.send(j, Plan::Close, 0.0);
        }
    }
}
