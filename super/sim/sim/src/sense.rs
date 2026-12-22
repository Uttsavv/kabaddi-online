use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

pub(crate) fn in_sight(yaw: f32, gap: V2) -> bool {
    wrap(gap.yaw() - yaw).abs() < T.sight
}

impl World {
    /// How close one defender is to ending the raid, 0 to 1.
    pub(crate) fn menace(&self, i: usize) -> f32 {
        let d = &self.p[i];
        if !d.active() {
            return 0.0;
        }
        let r = self.r();
        let gap = d.pos - r.pos;
        let dist = gap.len();
        let closing = (d.vel - r.vel).dot(-gap.norm_or(V2::ZERO));
        let near = ramp(dist, 4.6, 1.3);
        let hold = T.hold(d.tackle);
        match d.act {
            Act::Windup => {
                let reach = ramp(dist, hold.range + 1.6, hold.range);
                reach * lerp(0.5, 0.88, sat(d.act_t / d.act_span))
            }
            Act::Tackle if d.live => {
                let miss = (-gap - d.dir * (-gap).dot(d.dir)).len();
                ramp(miss, 1.9, 0.7) * lerp(0.75, 1.0, ramp(dist, hold.range, hold.reach))
            }
            Act::Blown | Act::Down | Act::Rise => 0.0,
            Act::Whiff | Act::Stagger | Act::Dodge => 0.08 * near,
            _ => near * (0.12 + 0.38 * d.intent) + near * 0.16 * sat(closing / 5.0),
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
        let mut calm = 1.0f32;
        let mut worst = 0.0f32;
        let mut from = V2::ZERO;
        for i in w.defenders() {
            let gap = w.p[i].pos - r.pos;
            let hidden = !in_sight(r.yaw, gap);
            let m = w.menace(i);
            let m = if hidden { sat(m * 1.3) } else { m };
            top = top.max(m);
            calm *= 1.0 - m * 0.6;
            if hidden && m > worst {
                worst = m;
                from = gap;
            }
        }
        let mut raw = top * 0.75 + (1.0 - calm) * 0.25;
        if r.act == Act::Struggle {
            raw = 0.7 + 0.3 * sat(w.grip);
        }
        raw = sat(raw + 0.12 * ramp(w.breath, 5.0, 0.0));
        let rate = if raw > w.danger { 9.0 } else { 2.4 };
        w.danger += (raw - w.danger) * sat(rate * dt);

        w.threat_t = if worst > 0.13 && r.act != Act::Struggle { 0.25 } else { (w.threat_t - dt).max(0.0) };
        if w.threat_t == 0.0 {
            w.threat = V2::ZERO;
        } else if worst > 0.0 {
            let to = from.yaw();
            w.threat = if w.threat == V2::ZERO { V2::from_yaw(to) } else { V2::from_yaw(turn(w.threat.yaw(), to, 9.0 * dt)) };
        }
    }
}
