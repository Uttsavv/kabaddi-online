//! The raider's own men while he is away: they watch, drift with the play and come up to the line for him.
use crate::kinds::*;
use crate::math::*;
use crate::step::{locomote, slide_to_rest};
use crate::tune::T;
use crate::world::*;

impl World {
    /// How much there is to shout about, 0 to 1.
    fn drama(&self) -> f32 {
        let r = self.r();
        if self.phase != Phase::Raid {
            0.0
        } else if r.act == Act::Struggle {
            1.0
        } else if self.tags > 0 && r.vel.x < -1.0 {
            0.8
        } else {
            (0.3 * ramp(r.pos.x, 1.5, T.court.baulk)).max(0.6 * self.danger)
        }
    }

    /// Where a waiting man would like to stand.
    fn vantage(&self, i: usize) -> V2 {
        let p = &self.p[i];
        let r = self.r();
        let home = p.brain.post;
        // No two of them come up equally far, so they never make a line.
        let keen = 0.45 + 0.55 * ((p.slot * 5 % 7) as f32 / 6.0);
        let mut to = v2(lerp(home.x, -T.mates_line, self.drama() * keen), home.z + r.pos.z * T.mates_drift);
        let back = self.tags > 0 && r.vel.x < -1.0 || r.pos.x < 0.0;
        let lane = r.pos.z + r.vel.z * 0.3;
        let off = to.z - lane;
        if back && off.abs() < T.mates_lane {
            to.z = lane + T.mates_lane * if off < 0.0 { -1.0 } else { 1.0 };
        }
        let mates = self.raiding as usize * TEAM;
        for j in (mates..mates + TEAM).filter(|&j| j != i && self.p[j].on_mat && !self.p[j].raider) {
            let gap = p.pos - self.p[j].pos;
            to += gap.norm_or(v2(0.0, if i < j { -1.0 } else { 1.0 })) * (T.mates_room - gap.len()).max(0.0);
        }
        let wide = T.court.half_width - T.court.lobby - 0.5;
        v2(to.x.clamp(0.6 - T.court.half_length, -T.mates_line), to.z.clamp(-wide, wide))
    }
}

impl Sim {
    pub(crate) fn teammate_act(&mut self, i: usize, dt: f32) {
        let me = self.p[i];
        if me.act == Act::Bench {
            return;
        }
        if me.act == Act::Move {
            self.p[i].go(Act::Watch);
        }
        let drama = self.drama();
        let to = self.vantage(i);
        let look = (self.r().pos - me.pos).yaw();
        let live = matches!(self.phase, Phase::Intro | Phase::Raid);
        let p = &mut self.p[i];
        p.act_t += dt;
        if p.act != Act::Watch || !live {
            slide_to_rest(p, 20.0, dt);
            p.pos += p.vel * dt;
            return;
        }
        p.intent = toward(p.intent, drama, if drama > p.intent { 1.4 } else { 0.4 } * dt);
        let err = to - p.pos;
        p.brain.settled = err.len() < if p.brain.settled { T.mates_leave } else { T.reach_spot };
        let want = if p.brain.settled { V2::ZERO } else { err.clamp_len(lerp(T.mates_pace[0], T.mates_pace[1], drama)) };
        p.brain.stick = p.brain.stick + (want - p.brain.stick).clamp_len(dt);
        let turn = if p.brain.settled && wrap(look - p.yaw).abs() < 0.35 { p.yaw } else { look };
        locomote(p, p.brain.stick, turn, &T.defender, 1.0, dt);
        p.pos += p.vel * dt;
    }
}
