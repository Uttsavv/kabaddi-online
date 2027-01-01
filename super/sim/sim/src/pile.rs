use crate::kinds::*;
use crate::math::*;
use crate::tune::{T, TICK};
use crate::world::*;

impl Sim {
    /// He drops on a raider who is already down. It costs him his place if the raider gets home, and adds nothing to the grip.
    fn fall_on(&mut self, i: usize) {
        self.touch(i);
        let r = *self.r();
        let p = &mut self.p[i];
        p.offset = (p.pos - r.pos).norm_or(-p.dir) * T.heap_offset;
        p.live = false;
        p.intent = 1.0;
        p.start(Act::Hold, 0.0, 0.0);
        let at = p.pos.lerp(r.pos, 0.6);
        self.grip = (self.grip + T.heap_weight).min(0.96);
        self.emit(Event { kind: EventKind::Land, actor: i as i8, target: NOBODY, power: 0.4, pos: at, ..Event::default() });
    }

    /// One who lies on him already takes hold in earnest.
    pub(crate) fn dig_in(&mut self) -> bool {
        let Some(i) = self.defenders().find(|&i| self.p[i].heaped && self.p[i].act == Act::Hold) else {
            return false;
        };
        self.p[i].heaped = false;
        self.grip = (self.grip + T.grip_join).min(0.96);
        true
    }

    pub(crate) fn grab(&mut self, i: usize) {
        if self.p[i].heaped {
            self.fall_on(i);
            return;
        }
        let first = self.holders() == 0;
        let room = self.room();
        let open = self.raider_open();
        self.touch(i);
        let ri = self.raider as usize;
        let r = self.p[ri];
        let floored = self.low > 0.5;
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        let firm = T.grip_open * open + if p.human { lerp(T.coil_grip[0], T.coil_grip[1], p.charge) } else { 0.0 };
        p.charge = 0.0;
        // A man who has thrown himself across the raider belongs on the side he came from, not where he would have landed.
        let gap = p.pos - r.pos;
        let out = if floored || gap.len() < 0.4 { -p.dir } else { gap }.norm_or(-p.dir);
        p.offset = out * hold.offset;
        p.intent = 1.0;
        p.live = false;
        p.stamina = p.stamina.max(0.6);
        p.tug_t = T.tug_rest;
        p.buf_attack = 0;
        p.start(Act::Hold, 0.0, 0.0);
        let out = r.pos.z.signum();
        let edge = p.tackle == TackleKind::Block && room < T.shove_room && p.dir.z * out > 0.35;
        let own = p.human;
        let shove = if edge {
            v2(p.dir.x * 1.5, out * T.trap_shove)
        } else if own && first {
            v2(T.own_drive, p.dir.z * hold.speed * 0.28)
        } else {
            p.dir * (hold.speed * 0.28)
        };
        let e = Event { kind: EventKind::Grab, actor: i as i8, target: ri as i8, tackle: p.tackle, count: 0, pos: p.pos.lerp(r.pos, 0.6), y: hold.height, ..Event::default() };
        if first {
            self.grip = T.grip_start + firm;
            self.grip = self.grip.max(T.grip_least);
            self.held_t = 0.0;
            self.flat = 0.0;
            self.hang();
            self.fall_at = hold.fall * if own { T.own_fall } else { 1.0 };
            self.heave_t = T.heave_lead;
            self.p[ri].charge = 0.0;
            self.p[ri].tug_t = T.tug_rest;
        } else {
            self.grip = (self.grip + T.grip_join).min(0.96);
            self.fall_at = self.fall_at.min(self.held_t + T.fall_join);
        }
        let r = &mut self.p[ri];
        r.live = false;
        r.y = 0.0;
        r.vel = r.vel * T.drag_keep + shove + if first { V2::ZERO } else { v2(T.join_haul * ramp(r.pos.x, 3.5, 1.5), 0.0) };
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
        self.zone = 0;
        self.broke = 0;
        let count = self.holders() as u8;
        self.emit(Event { count, ..e });
    }

    /// The grip gives at one moment in each pull, for both sides: 1 at that moment, 0 away from it.
    fn beat(&self) -> f32 {
        let off = (self.heave_t - T.heave_period).abs();
        if off < T.heave_width { 1.0 - 0.4 * off / T.heave_width } else { 0.0 }
    }

    /// A block can drive a held man over a boundary. A grip cannot put him out.
    pub(crate) fn dashed(&self) -> bool {
        self.defenders().any(|i| self.p[i].grips() && matches!(self.p[i].tackle, TackleKind::Block | TackleKind::Dash))
    }

    /// How a held raider stands, 1 free and 0 lost, by whichever is nearest to ending it: the grip, his breath or the line.
    pub(crate) fn chance(&self) -> f32 {
        let at = self.r().pos;
        let room = self.room().min(T.court.half_length - at.x);
        let line = if self.dashed() { sat(room / T.last_step) } else { 1.0 };
        (1.0 - sat(self.grip)).min(sat(self.breath / T.last_gasp)).min(line)
    }

    /// Everyone's pull on the raider, and his on them. `grip` 1 is pinned, 0 is free.
    pub(crate) fn pile_step(&mut self, dt: f32) {
        let ri = self.raider as usize;
        if self.p[ri].act != Act::Struggle {
            self.low = match self.p[ri].act {
                Act::Pinned => sat(self.low + dt / T.fall_time),
                Act::Down => self.low,
                _ => sat(self.low - dt / T.get_up),
            };
            if self.p[ri].act == Act::Pinned {
                let drag = (T.pin_clear - self.p[ri].pos.x).clamp(0.0, T.pin_haul * dt);
                for i in 0..PLAYERS {
                    if i == ri || self.p[i].act == Act::Hold {
                        self.w.p[i].pos.x += drag;
                    }
                }
            }
            return;
        }
        let foes = self.defenders();
        let stand = if self.fired_up() { T.stand_grip } else { 1.0 };
        let awake = if self.awake() { T.awake_strength } else { 1.0 };
        let mut n = 0.0f32;
        let mut hold_rate = 0.0;
        let mut drag = 1.0;
        let mut centre = V2::ZERO;
        self.heave_t += dt;
        if self.heave_t > T.heave_period + T.heave_width {
            self.heave_t -= T.heave_period;
        }
        let beat = self.beat();
        let mut clinch = 0.0;
        let led = foes.clone().any(|i| self.p[i].human && self.p[i].act == Act::Hold);
        for i in foes.clone() {
            let p = &mut self.w.p[i];
            if !p.grips() {
                continue;
            }
            p.stamina = (p.stamina - 0.1 * dt).max(0.0);
            let h = T.hold(p.tackle);
            let will = match (led, p.human) {
                (true, true) => T.own_grip,
                (true, false) => T.own_help,
                _ => 1.0,
            };
            hold_rate += will * h.grip * (0.6 + 0.4 * p.stamina) * [1.0, 0.8, 0.6, 0.5][(n as usize).min(3)];
            drag *= if n == 0.0 { h.drag } else { 0.9 };
            centre += p.offset;
            clinch += T.clinch * tug(p, beat, dt);
            n += 1.0;
        }
        if n == 0.0 {
            self.free();
            return;
        }
        let pull = tug(&mut self.p[ri], beat, dt);
        let r = self.p[ri];
        self.held_t += dt;
        self.flat = sat(self.flat + if n > 1.0 { dt } else { -dt } / T.flat_time);
        let away = -(centre.norm_or(V2::ZERO));
        let home = v2(-1.0, 0.0);
        // The lens leaves his back while he is held, so any push on the stick is a pull for home.
        let stick = if r.human && r.wish.len() > 0.3 { home * r.wish.len() } else { r.wish };
        // Pulling against the hold loosens it; pulling into it only tires you.
        let angle = stick.dot((away * 0.5 + home).norm_or(home));
        let tired = 0.55 + 0.45 * r.stamina;
        let effort = T.pull * angle.max(0.0) * tired;
        let mut kick = V2::ZERO;
        if pull > 0.0 {
            self.grip -= T.heave * pull * tired * awake * (0.55 + 0.45 * angle.max(0.0)) / libm::sqrtf(n);
            kick = stick * (T.heave_kick * pull * awake / n);
            if self.low == 0.0 {
                self.fall_at += T.fall_stall * pull;
            }
        }
        if clinch > 0.0 {
            self.grip += clinch;
            kick += home * (-T.heave_kick * clinch / T.clinch);
        }
        let ramp = 1.0 + T.grip_ramp * self.held_t;
        self.grip += (T.grip_rate * hold_rate * stand * ramp / lerp(1.0, awake, 0.6) - effort * awake) * dt;

        if led {
            self.grip += T.settle_rate * (self.held_t - T.settle_from).max(0.0) * (self.grip - 0.5) * dt;
        }

        if self.held_t > self.fall_at {
            let was = self.low;
            self.low = sat(self.low + dt / T.fall_time);
            if was < T.fall_lands && self.low >= T.fall_lands {
                self.emit(Event { kind: EventKind::Land, actor: ri as i8, target: NOBODY, power: 0.35, pos: r.pos, ..Event::default() });
            }
        }
        let slack = 1.0 - 0.5 * sat(self.grip);
        let speed = T.drag_speed * lerp(1.0, T.crawl, self.low) * drag * awake * slack * tired / (1.0 + T.drag_share * (n - 1.0));
        let toward_line = if r.pos.x < 2.0 || self.side_line() - r.pos.z.abs() > 1.1 { v2(1.0, 0.0) } else { v2(0.4, r.pos.z.signum()) };
        let goal = stick * speed + toward_line * (T.haul * n * stand / awake);
        let (side, dashed) = (self.side_line(), self.dashed());
        let settle = lerp(T.carry, 9.0, sat(self.held_t / T.carry_time));
        let r = &mut self.w.p[ri];
        r.stamina = (r.stamina - 0.07 * dt).max(0.0);
        r.vel = r.vel + (goal - r.vel) * sat(settle * dt) + kick;
        r.vel = r.vel.clamp_len(5.0);
        r.pos += r.vel * dt;
        if !dashed {
            r.pos.x = r.pos.x.min(T.court.half_length - 0.3);
            r.pos.z = r.pos.z.clamp(0.3 - side, side - 0.3);
        }
        let face = (home * 0.7 + stick + away * 0.2).norm_or(home).yaw();
        r.yaw = turn(r.yaw, face, 4.5 * dt);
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
            // He goes down beside the raider or behind him, never under his chest.
            let held = w.p[i].offset.norm_or(v2(1.0, 0.0));
            if w.low > 0.0 && held.x < T.fall_clear {
                let side = v2(0.0, if held.z < 0.0 { -1.0 } else { 1.0 });
                w.p[i].offset += (v2(1.0, 0.0) - held * held.x).norm_or(side) * (T.fall_round * TICK);
            }
            for j in i + 1..foes.end {
                if w.p[j].act != Act::Hold {
                    continue;
                }
                let room = if w.p[i].heaped == w.p[j].heaped { T.abreast } else { T.heap_abreast };
                let d = w.p[j].offset - w.p[i].offset;
                if d.len() < room {
                    let n = d.norm_or(w.p[i].offset.right().norm_or(v2(0.0, 1.0))) * ((room - d.len()) * 0.5).min(0.02);
                    w.p[i].offset = w.p[i].offset - n;
                    w.p[j].offset += n;
                }
            }
            let p = &mut w.p[i];
            p.offset = p.offset.norm_or(v2(1.0, 0.0)) * if p.heaped { T.heap_offset } else { T.hold(p.tackle).offset };
            let to = rpos + p.offset;
            p.pos += ((to - p.pos) * 0.35).clamp_len(T.hold_pull * TICK);
            p.vel = rvel;
            p.yaw = turn(p.yaw, (-p.offset).yaw(), 0.2);
        }
    }

    /// The two men within reach who stand most in the way he breaks out.
    fn in_his_way_out(&self) -> [Option<usize>; 2] {
        let r = self.r();
        let out = r.wish.norm_or(v2(-1.0, 0.0));
        let mut best = [(0.0, None); 2];
        for i in self.defenders() {
            let p = &self.p[i];
            let gap = p.pos - r.pos;
            let ahead = gap.norm_or(V2::ZERO).dot(out);
            if (p.act == Act::Hold || p.active() && p.solid() && gap.len() < T.jolt[1]) && ahead > best[1].0 {
                best[1] = (ahead, Some(i));
                best.sort_unstable_by(|a, b| b.0.total_cmp(&a.0));
            }
        }
        best.map(|b| b.1)
    }

    /// Holders who lose their grip stumble a step and come again.
    pub(crate) fn throw_off(&mut self, burst: bool) {
        let ri = self.raider as usize;
        let rpos = self.p[ri].pos;
        let count = self.holders() as u8;
        let floored = self.low > 0.5;
        let hit = self.in_his_way_out();
        for i in self.defenders() {
            let away = self.p[i].pos - rpos;
            let blast = if hit.contains(&Some(i)) { T.blast } else { 1.0 };
            if self.p[i].act == Act::Hold {
                let away = away.norm_or(v2(1.0, 0.0));
                let p = &mut self.p[i];
                let flat = floored || p.tackle == TackleKind::Ankle;
                p.vel = away * T.shrug * if burst { 1.8 } else { 1.0 } * if flat { T.shrug_low } else { 1.0 } * blast;
                if flat {
                    p.start(Act::Rise, T.rise_time, 0.0);
                } else {
                    p.start(Act::Stagger, T.stagger_time, 0.0);
                }
            } else if self.p[i].active() && self.p[i].solid() && away.len() < if burst { T.burst_radius } else { T.jolt[1] } {
                let p = &mut self.p[i];
                p.vel = away.norm_or(v2(1.0, 0.0)) * if burst { 5.0 } else { T.jolt[0] * blast };
                p.live = false;
                p.start(Act::Stagger, T.stagger_time, 0.0);
            }
        }
        self.send_after(hit);
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_break);
        let r = &mut self.p[ri];
        r.charge = 0.0;
        r.safe_t = 0.35;
        r.buf_attack = 0;
        r.vel = r.wish * 4.0;
        if burst {
            r.stamina = (r.stamina - T.burst_stamina).max(0.0);
            r.start(Act::Burst, 0.24, 0.0);
            self.note(EventKind::Burst);
        } else if floored {
            r.vel = r.wish;
            r.safe_t = T.break_time + 0.1;
            r.start(Act::Burst, T.break_time, 0.0);
            self.climb = T.climb[0];
        } else {
            r.go(Act::Move);
        }
        self.grip = 0.0;
        self.hit_stop(T.stop_burst);
        let pos = rpos;
        self.emit(Event { kind: EventKind::BreakFree, actor: ri as i8, target: NOBODY, count, pos, ..Event::default() });
    }

    /// The nearest men who were thrown off and do not stand in his way dive after him.
    fn send_after(&mut self, ahead: [Option<usize>; 2]) {
        for wait in T.chase_after {
            let at = self.r().pos;
            let far = |i: &usize| (self.p[*i].pos - at).len();
            let free = |i: &usize| self.p[*i].act == Act::Stagger && self.p[*i].act_t == 0.0 && !self.p[*i].human && !self.p[*i].chases && !ahead.contains(&Some(*i));
            let Some(i) = self.defenders().filter(free).min_by(|a, b| far(a).total_cmp(&far(b))) else { return };
            self.p[i].act_span = wait;
            self.p[i].chases = true;
        }
    }

    fn free(&mut self) {
        self.grip = 0.0;
        let r = self.rm();
        r.charge = 0.0;
        r.go(Act::Move);
    }
}

/// What one press is worth. Hammering the button leaves no weight behind any single pull.
fn tug(p: &mut Player, beat: f32, dt: f32) -> f32 {
    p.tug_t += dt;
    if p.buf_attack != T.buffer_ticks && p.buf_evade != T.buffer_ticks {
        return 0.0;
    }
    let rest = sat(p.tug_t / T.tug_rest);
    p.buf_attack = 0;
    p.buf_evade = 0;
    p.tug_t = 0.0;
    beat * rest * rest
}
