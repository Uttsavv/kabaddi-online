use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

impl Sim {
    pub(crate) fn grab(&mut self, i: usize) {
        let first = self.holders() == 0;
        let late = self.last_line();
        let room = self.room();
        self.touch(i);
        let ri = self.raider as usize;
        let r = self.p[ri];
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        let firm = if p.human { lerp(T.coil_grip[0], T.coil_grip[1], p.charge) } else { 0.0 };
        p.charge = 0.0;
        let out = (p.pos - r.pos).norm_or(-p.dir);
        p.offset = out * hold.offset;
        p.intent = 1.0;
        p.live = false;
        p.stamina = p.stamina.max(0.6);
        p.start(Act::Hold, 0.0, 0.0);
        let out = r.pos.z.signum();
        let edge = p.tackle == TackleKind::Block && room < T.trap_room && p.dir.z * out > 0.35;
        let shove = if edge { v2(p.dir.x * 1.5, out * T.trap_shove) } else { p.dir * (hold.speed * 0.28) };
        let e = Event { kind: EventKind::Grab, actor: i as i8, target: ri as i8, tackle: p.tackle, count: 0, pos: p.pos.lerp(r.pos, 0.6), y: hold.height, ..Event::default() };
        if first {
            self.grip = T.grip_start + firm - if late { 0.1 } else { 0.0 };
            self.held_t = 0.0;
            self.heave_t = 0.4;
            self.p[ri].charging = false;
            self.p[ri].charge = 0.0;
        } else {
            self.grip = (self.grip + T.grip_join).min(0.96);
        }
        let r = &mut self.p[ri];
        r.live = false;
        r.y = 0.0;
        r.vel = r.vel * T.drag_keep + shove;
        if r.act != Act::Struggle {
            r.go(Act::Struggle);
        }
        r.buf_attack = 0;
        r.buf_evade = 0;
        r.lean = 0.0;
        let side = 1 - self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_grab);
        self.hit_stop(T.stop_grab);
        self.phantom = 0;
        let count = self.holders() as u8;
        self.emit(Event { count, ..e });
    }

    fn last_line(&self) -> bool {
        self.r().pos.x < T.doubt_line
    }

    /// Everyone's pull on the raider, and his on them. `grip` 1 is pinned, 0 is free.
    pub(crate) fn pile_step(&mut self, dt: f32) {
        let ri = self.raider as usize;
        if self.p[ri].act != Act::Struggle {
            return;
        }
        let foes = self.defenders();
        let stand = if self.fired_up() { T.stand_grip } else { 1.0 };
        let awake = if self.awake() { T.awake_strength } else { 1.0 };
        let mut n = 0.0f32;
        let mut hold_rate = 0.0;
        let mut drag = 1.0;
        let mut centre = V2::ZERO;
        for i in foes.clone() {
            let p = &mut self.w.p[i];
            if p.act != Act::Hold {
                continue;
            }
            p.act_t += dt;
            p.stamina = (p.stamina - 0.1 * dt).max(0.0);
            let h = T.hold(p.tackle);
            hold_rate += h.grip * (0.6 + 0.4 * p.stamina) * [1.0, 0.8, 0.6, 0.5][(n as usize).min(3)];
            drag *= if n == 0.0 { h.drag } else { 0.9 };
            centre += p.offset;
            n += 1.0;
        }
        if n == 0.0 {
            self.free();
            return;
        }
        let r = self.p[ri];
        self.held_t += dt;
        self.heave_t += dt;
        let away = -(centre.norm_or(V2::ZERO));
        let home = v2(-1.0, 0.0);
        let stick = r.wish;
        // Pulling against the hold loosens it; pulling into it only tires you.
        let angle = stick.dot((away * 0.5 + home).norm_or(home));
        let tired = 0.55 + 0.45 * r.stamina;
        let effort = T.pull * angle.max(0.0) * tired;
        let mut kick = V2::ZERO;
        if r.charging {
            hold_rate *= T.burst_calm;
        }
        let tapped = r.buf_attack == T.buffer_ticks || r.buf_evade == T.buffer_ticks;
        if tapped {
            let beat = (self.heave_t - T.heave_beat).abs();
            let timing = if self.heave_t < 0.1 { 0.0 } else { 0.4 + 0.6 * sat(1.0 - beat / T.heave_width) };
            self.grip -= T.heave * timing * tired * awake * (0.55 + 0.45 * angle.max(0.0)) / libm::sqrtf(n);
            kick = stick * (T.heave_kick * timing * awake / n);
            self.heave_t = 0.0;
        }
        let ramp = 1.0 + T.grip_ramp * self.held_t;
        self.grip += (T.grip_rate * T.level(self.config.difficulty).grip * hold_rate * stand * ramp / lerp(1.0, awake, 0.6) - effort * awake) * dt;

        let slack = 1.0 - 0.5 * sat(self.grip);
        let speed = T.drag_speed * drag * awake * slack * tired / (1.0 + T.drag_share * (n - 1.0));
        let toward_line = if r.pos.x < 2.0 || self.side_line() - r.pos.z.abs() > 1.1 { v2(1.0, 0.0) } else { v2(0.4, r.pos.z.signum()) };
        let goal = stick * speed + toward_line * (T.haul * n * stand / awake);
        let r = &mut self.w.p[ri];
        r.stamina = (r.stamina - 0.07 * dt).max(0.0);
        r.act_t += dt;
        r.vel = r.vel + (goal - r.vel) * sat(9.0 * dt) + kick;
        r.vel = r.vel.clamp_len(5.0);
        r.pos += r.vel * dt;
        let face = (home * 0.7 + stick + away * 0.2).norm_or(home).yaw();
        r.yaw = turn(r.yaw, face, 4.5 * dt);
        if r.held_ticks >= T.hold_ticks {
            if !r.charging {
                r.charging = true;
                r.charge = 0.1;
                self.note(EventKind::ChargeStart);
            }
            let r = &mut self.w.p[ri];
            let was = r.charge;
            r.charge = sat(r.charge + dt / T.burst_time);
            r.aura = r.charge;
            if was < 1.0 && r.charge >= 1.0 {
                self.note(EventKind::ChargeFull);
            }
        } else if r.charging {
            r.charging = false;
            let need = T.burst_need[0] + T.burst_need[1] * (n - 1.0);
            if r.charge >= need.min(1.0) && r.stamina >= T.burst_stamina {
                self.throw_off(true);
                return;
            }
            r.charge = 0.0;
        }
        self.arrange();
        if self.grip <= 0.0 {
            self.throw_off(false);
        }
    }

    fn arrange(&mut self) {
        let w = &mut self.w;
        let rpos = w.r().pos;
        let rvel = w.r().vel;
        let foes = w.defenders();
        for i in foes.clone() {
            if w.p[i].act != Act::Hold {
                continue;
            }
            for j in i + 1..foes.end {
                if w.p[j].act != Act::Hold {
                    continue;
                }
                let d = w.p[j].offset - w.p[i].offset;
                if d.len() < 0.5 {
                    let n = d.norm_or(w.p[i].offset.right().norm_or(v2(0.0, 1.0))) * 0.02;
                    w.p[i].offset = w.p[i].offset - n;
                    w.p[j].offset += n;
                }
            }
            let p = &mut w.p[i];
            p.offset = p.offset.norm_or(v2(1.0, 0.0)) * T.hold(p.tackle).offset;
            let to = rpos + p.offset;
            p.pos = p.pos.lerp(to, 0.35);
            p.vel = rvel;
            p.yaw = turn(p.yaw, (-p.offset).yaw(), 0.2);
        }
    }

    /// Holders thrown clear have touched the raider, so they are out if he gets home, but they get up and come again.
    pub(crate) fn throw_off(&mut self, burst: bool) {
        let ri = self.raider as usize;
        let rpos = self.p[ri].pos;
        let count = self.holders() as u8;
        let power = if burst { 0.8 } else { 0.3 };
        for i in self.defenders() {
            let away = self.p[i].pos - rpos;
            if self.p[i].act == Act::Hold {
                self.knock_out(i, away.norm_or(v2(1.0, 0.0)), power);
                self.p[i].spent = false;
            } else if burst && self.p[i].active() && away.len() < T.burst_radius && self.p[i].act != Act::Blown {
                let p = &mut self.p[i];
                p.vel = away.norm_or(v2(1.0, 0.0)) * 5.0;
                p.live = false;
                p.start(Act::Stagger, T.stagger_time, 0.0);
            }
        }
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_break);
        let r = &mut self.p[ri];
        r.charging = false;
        r.charge = 0.0;
        r.safe_t = 0.35;
        r.buf_attack = 0;
        r.vel = r.wish * 4.0;
        if burst {
            r.stamina = (r.stamina - T.burst_stamina).max(0.0);
            r.start(Act::Burst, 0.24, 0.0);
            self.note(EventKind::Burst);
        } else {
            r.go(Act::Move);
        }
        self.grip = 0.0;
        self.hit_stop(T.stop_burst);
        let pos = rpos;
        self.emit(Event { kind: EventKind::BreakFree, actor: ri as i8, target: NOBODY, count, pos, ..Event::default() });
    }

    fn free(&mut self) {
        self.grip = 0.0;
        let r = self.rm();
        r.charging = false;
        r.charge = 0.0;
        r.go(Act::Move);
    }
}
