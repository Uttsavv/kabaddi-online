use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

pub(crate) fn in_sight(yaw: f32, gap: V2) -> bool {
    wrap(gap.yaw() - yaw).abs() < T.sight
}

impl World {
    /// How close one defender is to ending the raid, 0 to 1.
    /// Calm ground sits low, a man making up his mind climbs, and only a launched tackle on line reaches the top.
    pub(crate) fn menace(&self, i: usize) -> f32 {
        let d = &self.p[i];
        if !d.active() {
            return 0.0;
        }
        let r = self.r();
        let gap = d.pos - r.pos;
        let dist = gap.len();
        let near = ramp(dist, 3.6, 1.2);
        let hold = T.hold(d.tackle);
        match d.act {
            Act::Windup => {
                let reach = ramp(dist, hold.range + 1.6, hold.range);
                let span = if d.open_coil { 0.7 } else { d.act_span.max(0.05) };
                reach * lerp(0.3, 0.72, sat(d.act_t / span))
            }
            Act::Tackle if d.live => {
                let miss = (-gap - d.dir * (-gap).dot(d.dir)).len();
                ramp(miss, 1.7, 0.8) * lerp(0.9, 1.0, ramp(dist, hold.range, hold.reach))
            }
            Act::Blown | Act::Down | Act::Rise => 0.0,
            Act::Whiff | Act::Stagger | Act::Dodge | Act::Awaken => 0.0,
            _ if d.brain.plan == Plan::Close && d.brain.delay <= 0.0 && !d.human => ramp(dist, 4.4, 1.6) * 0.32,
            Act::Move if self.braced(i) => {
                let closing = (r.vel - d.vel).dot(gap.norm_or(V2::ZERO));
                (near * 0.14).max(ramp(dist, 2.4, 1.0) * ramp(closing, 3.0, 5.0) * 0.8)
            }
            // The man at his back who has crept inside a lunge.
            Act::Move if !d.human && !in_sight(r.yaw, gap) => (near * 0.14).max(ramp(dist, 3.0, 1.7) * 0.28),
            _ => near * 0.14,
        }
    }
}

impl World {
    /// Whether this man means it: a feint or a circling step is not a threat worth a warning.
    fn coming(&self, i: usize) -> bool {
        let d = &self.p[i];
        match d.act {
            Act::Tackle => d.live,
            Act::Windup => !d.sham && d.brain.cancel_at == 0.0,
            Act::Move if !d.human => {
                let dist = (d.pos - self.r().pos).len();
                dist < 2.3 && (d.brain.plan == Plan::Stalk || d.brain.plan == Plan::Close && d.brain.delay <= 0.0)
            }
            _ => false,
        }
    }
}

impl Sim {
    pub(crate) fn sense_step(&mut self, dt: f32) {
        let w = &mut self.w;
        if w.phase != Phase::Raid {
            w.danger = toward(w.danger, 0.0, 1.5 * dt);
            return;
        }
        let r = *w.r();
        let mut top = 0.0f32;
        let mut worst = 0.0f32;
        let mut from = V2::ZERO;
        for i in w.defenders() {
            let gap = w.p[i].pos - r.pos;
            let hidden = !in_sight(r.yaw, gap);
            let m = w.menace(i);
            let m = if hidden { sat(m * 1.2) } else { m };
            top = top.max(m);
            if hidden && m > worst && w.coming(i) {
                worst = m;
                from = gap;
            }
        }
        let mut raw = top;
        if r.act == Act::Struggle {
            raw = 0.7 + 0.3 * sat(w.grip);
        }
        raw = sat(raw + 0.15 * ramp(w.breath, 5.0, 0.0));
        let rate = match raw > w.danger {
            true if raw > 0.75 => 26.0,
            true => 7.0,
            false => 3.2,
        };
        w.danger += ((raw - w.danger) * sat(rate * dt)).min(0.15);

        w.threat_t = if worst > 0.1 && r.act != Act::Struggle { 0.14 } else { (w.threat_t - dt).max(0.0) };
        if w.threat_t == 0.0 {
            w.threat = V2::ZERO;
        } else if worst > 0.0 {
            let to = from.yaw();
            w.threat = if w.threat == V2::ZERO { V2::from_yaw(to) } else { V2::from_yaw(turn(w.threat.yaw(), to, 9.0 * dt)) };
        }
    }
}
