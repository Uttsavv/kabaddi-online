use crate::kinds::*;
use crate::math::*;
use crate::tune::{T, TICK};
use crate::world::*;

impl Sim {
    pub(crate) fn grab(&mut self, i: usize) {
        let first = self.holders() == 0;
        self.touch(i);
        let room = self.side_line() - self.r().pos.z.abs();
        let ri = self.raider as usize;
        let r = self.p[ri];
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        let dared = p.human;
        let sure = if p.human { p.odds } else { 0.0 };
        p.pull_t = 0.0;
        p.offset = (p.pos - r.pos).norm_or(-p.dir) * hold.offset;
        p.intent = 1.0;
        p.live = false;
        p.start(Act::Hold, 0.0, 0.0);
        let out = if r.pos.z < 0.0 { -1.0 } else { 1.0 };
        // Near a line a dash is a shove over it.
        let edge = matches!(p.tackle, TackleKind::Dash | TackleKind::Block) && room < T.shove_room && p.dir.z * out > 0.3;
        let shove = if edge { v2(p.dir.x * 1.2, out * T.shove) } else { p.dir * (hold.speed * T.impact) };
        let e = Event { kind: EventKind::Grab, actor: i as i8, target: ri as i8, tackle: p.tackle, pos: p.pos.lerp(r.pos, 0.6), y: hold.height, ..Event::default() };
        if first {
            self.grip = T.grip_start + T.sure_grip * sure;
            self.held_t = 0.0;
            self.heave_t = 0.4;
        } else {
            self.grip = (self.grip + T.grip_join).min(0.97);
        }
        let r = &mut self.p[ri];
        r.live = false;
        r.running = false;
        r.y = 0.0;
        r.travel = 0.0;
        r.lean = 0.0;
        r.buf_touch = 0;
        r.buf_dodge = 0;
        r.burst_t = 0.0;
        r.open_t = 0.0;
        r.rushed = false;
        r.vel = r.vel * 0.35 + shove;
        if r.act != Act::Struggle {
            r.go(Act::Struggle);
        }
        self.hit_stop(T.stop_grab);
        if dared {
            self.stoke(i, T.fire[6]);
        }
        let count = self.holders() as u8;
        self.emit(Event { count, ..e });
    }

    /// Everyone's pull on the raider, and his on them. `grip` 1 is pinned, 0 is free.
    pub(crate) fn pile_step(&mut self, dt: f32) {
        let ri = self.raider as usize;
        if self.p[ri].act != Act::Struggle {
            return;
        }
        let mut n = 0usize;
        let (mut hold, mut drag, mut pulled) = (0.0, 1.0, 0.0);
        for i in self.defenders() {
            let p = &mut self.w.p[i];
            if p.act == Act::Hold {
                p.act_t += dt;
                p.pull_t += dt;
                if p.human && p.buf_touch == T.buffer_ticks && p.pull_t > T.haul_beat {
                    p.pull_t = 0.0;
                    pulled += T.haul;
                }
                hold += T.hold(p.tackle).grip;
                drag *= T.hold(p.tackle).drag;
                n += 1;
            }
        }
        if n == 0 {
            self.grip = 0.0;
            self.rm().go(Act::Move);
            return;
        }
        self.grip = (self.grip + pulled).min(1.0);
        let k = (n - 1).min(3);
        let base = if self.super_on() { T.super_grip } else { 1.0 };
        self.held_t += dt;
        self.heave_t += dt;
        let r = self.p[ri];
        let home = (-r.wish.x).max(0.0);
        let tired = 0.55 + 0.45 * r.stamina;
        let tapped = r.buf_touch == T.buffer_ticks || r.buf_dodge == T.buffer_ticks;
        let mut kick = V2::ZERO;
        if tapped && self.heave_t > 0.1 {
            let timing = 0.45 + 0.55 * sat(1.0 - (self.heave_t - T.heave_beat).abs() / T.heave_width);
            self.grip -= T.heave * timing * tired * (0.5 + 0.5 * home);
            kick = (r.wish * 0.7 + v2(-0.5, 0.0)).clamp_len(1.0) * (T.lunge * timing * tired * drag / (n as f32));
            self.heave_t = 0.0;
        }
        let level = T.level(self.config.difficulty);
        self.grip += (T.grip_rate[k] * hold / n as f32 * level.grip * base * (1.0 + 0.25 * self.held_t) - 0.1 * home * tired) * dt;
        let goal = r.wish * (T.drag_speed[k] * drag * tired * (1.0 - 0.5 * sat(self.grip))) + v2(T.drive[k] * (0.4 + 0.6 * self.grip), 0.0);
        let r = &mut self.w.p[ri];
        r.stamina = (r.stamina - 0.08 * dt).max(0.0);
        r.act_t += dt;
        r.vel = r.vel + (goal - r.vel) * sat(6.5 * dt) + kick;
        r.pos += r.vel * dt;
        r.yaw = turn(r.yaw, PI, 4.0 * dt);
        self.arrange();
        if self.grip <= 0.0 {
            self.break_free();
        }
    }

    fn arrange(&mut self) {
        let w = &mut self.w;
        let (rpos, rvel) = (w.r().pos, w.r().vel);
        let foes = w.defenders();
        for i in foes.clone() {
            if w.p[i].act != Act::Hold {
                continue;
            }
            for j in i + 1..foes.end {
                let d = w.p[j].offset - w.p[i].offset;
                if w.p[j].act == Act::Hold && d.len() < 0.5 {
                    let n = d.norm_or(w.p[i].offset.right().norm_or(v2(0.0, 1.0))) * 0.02;
                    w.p[i].offset += -n;
                    w.p[j].offset += n;
                }
            }
            let p = &mut w.p[i];
            p.offset = p.offset.norm_or(v2(1.0, 0.0)) * T.hold(p.tackle).offset;
            p.pos = (p.pos + rvel * TICK).lerp(rpos + p.offset, 0.18);
            p.vel = rvel;
            p.yaw = turn(p.yaw, (-p.offset).yaw(), 0.2);
        }
    }

    /// Men he shakes off have touched him, so they are out if he gets home, but they get up and come again.
    fn break_free(&mut self) {
        let count = self.holders() as u8;
        let pos = self.r().pos;
        for i in self.defenders() {
            let p = &mut self.p[i];
            if p.act == Act::Hold {
                p.vel = p.offset.norm_or(v2(1.0, 0.0)) * 2.0;
                p.start(Act::Down, T.sprawl_time, 0.0);
            }
        }
        let r = self.rm();
        r.safe_t = 0.4;
        r.vel = r.wish * 3.0;
        r.running = r.wish.x < -0.3;
        r.go(Act::Move);
        self.grip = 0.0;
        let me = self.raider as usize;
        self.stoke(me, T.fire[5]);
        self.emit(Event { kind: EventKind::BreakFree, actor: self.w.raider as i8, target: NOBODY, count, pos, ..Event::default() });
    }
}
