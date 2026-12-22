use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

pub(crate) fn in_sight(yaw: f32, gap: V2) -> bool {
    wrap(gap.yaw() - yaw).abs() < T.sight
}

impl World {
    /// How close one defender is to ending the raid, 0 to 1. A set man sits low, one told to go climbs, and only a launched tackle on line reaches the top.
    pub(crate) fn menace(&self, i: usize) -> f32 {
        let d = &self.p[i];
        if !d.active() {
            return 0.0;
        }
        let gap = d.pos - self.r().pos;
        let dist = gap.len();
        let hold = T.hold(d.tackle);
        match d.act {
            Act::Windup if !d.sham => ramp(dist, hold.range + 1.4, hold.range) * lerp(0.35, 0.78, sat(d.act_t / d.act_span.max(0.05))),
            Act::Tackle if d.live => {
                let miss = (-gap - d.dir * (-gap).dot(d.dir)).len();
                ramp(miss, 1.7, 0.8) * lerp(0.9, 1.0, ramp(dist, hold.range, hold.reach))
            }
            Act::Move if d.brain.job == Job::Go && d.brain.delay <= 0.0 && !d.human => ramp(dist, 4.4, 1.6) * 0.35,
            Act::Move => ramp(dist, 3.4, 1.4) * 0.16,
            _ => 0.0,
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
        let (mut top, mut worst, mut from) = (0.0f32, 0.0f32, V2::ZERO);
        for i in w.defenders() {
            let gap = w.p[i].pos - r.pos;
            let m = w.menace(i);
            top = top.max(m);
            if m > worst && !in_sight(r.yaw, gap) {
                worst = m;
                from = gap;
            }
        }
        let mut raw = if r.act == Act::Struggle { 0.7 + 0.3 * sat(w.grip) } else { top };
        raw = sat(raw + 0.15 * ramp(w.breath, 5.0, 0.0));
        let rate = match raw > w.danger {
            true if raw > 0.75 => 26.0,
            true => 7.0,
            false => 3.2,
        };
        w.danger += ((raw - w.danger) * sat(rate * dt)).min(0.15);

        w.threat_t = if worst > 0.12 && r.act != Act::Struggle { 0.14 } else { (w.threat_t - dt).max(0.0) };
        if w.threat_t == 0.0 {
            w.threat = V2::ZERO;
        } else if worst > 0.0 {
            let to = from.yaw();
            w.threat = if w.threat == V2::ZERO { V2::from_yaw(to) } else { V2::from_yaw(turn(w.threat.yaw(), to, 9.0 * dt)) };
        }
    }
}
