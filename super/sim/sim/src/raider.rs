use crate::kinds::*;
use crate::math::*;
use crate::step::{locomote, slide_to_rest};
use crate::tune::{Evade, T, TICK};
use crate::world::*;

#[derive(Clone, Copy)]
pub(crate) struct Incoming {
    pub from: usize,
    pub eta: f32,
}

impl World {
    /// How exposed the raider is right now, 0 set to 1 helpless.
    pub(crate) fn raider_open(&self) -> f32 {
        let r = self.r();
        match r.act {
            Act::Strike if !r.live && r.launched => {
                if r.hits == 0 {
                    1.0
                } else {
                    0.5
                }
            }
            Act::Dodge | Act::Leap | Act::Slide if r.act_t > r.act_span * 0.75 => 0.6,
            Act::Charge => 0.55,
            Act::Struggle => 1.0,
            _ => 0.0,
        }
    }

    /// Soonest tackle that will actually arrive if nothing changes.
    pub(crate) fn incoming(&self) -> Option<Incoming> {
        let r = self.r();
        let mut best: Option<Incoming> = None;
        for i in self.defenders() {
            let d = &self.p[i];
            let hold = T.hold(d.tackle);
            let gap = r.pos - d.pos;
            let dist = gap.len();
            let run = (dist - hold.reach).max(0.0) / hold.speed;
            let eta = match d.act {
                Act::Windup if dist < hold.range + 0.9 => (d.act_span - d.act_t).max(0.0) + run,
                Act::Tackle if d.act_t < d.act_hit + hold.active => {
                    let along = gap.dot(d.dir);
                    let miss = (gap - d.dir * along).len();
                    if along < 0.0 || miss > hold.reach + 0.35 {
                        continue;
                    }
                    run
                }
                _ => continue,
            };
            if best.is_none_or(|b| eta < b.eta) {
                best = Some(Incoming { from: i, eta });
            }
        }
        best
    }

    /// The defender a strike along `aim` would go for.
    pub(crate) fn pick(&self, aim: V2, range: f32, cone: f32, skip: u16) -> Option<usize> {
        let r = self.r();
        let mut best = None;
        let mut best_score = f32::MAX;
        for i in self.defenders() {
            let d = &self.p[i];
            if !d.active() || matches!(d.act, Act::Hold | Act::Blown | Act::Down | Act::Rise) || skip >> (i % TEAM) & 1 == 1 {
                continue;
            }
            let gap = d.pos + (d.vel - r.vel * 0.3) * 0.08 - r.pos;
            let dist = gap.len();
            let off = libm::acosf(gap.norm_or(aim).dot(aim).clamp(-1.0, 1.0));
            if dist > range || off > cone {
                continue;
            }
            let ripe = if matches!(d.act, Act::Windup | Act::Whiff | Act::Stagger) { 0.3 } else { 0.0 };
            let score = dist / range + off / cone * 0.9 - ripe;
            if score < best_score {
                best_score = score;
                best = Some(i);
            }
        }
        best
    }

    pub(crate) fn immune(&self, kind: TackleKind) -> bool {
        let r = self.r();
        if r.safe_t > 0.0 || r.act == Act::Awaken || r.act == Act::Burst {
            return true;
        }
        let t = r.act_t / r.act_span.max(0.01);
        match r.act {
            Act::Strike => r.live && r.charge > 0.0,
            Act::Leap => (0.08..0.88).contains(&t) && matches!(kind, TackleKind::Ankle | TackleKind::Thigh),
            Act::Slide => (0.05..0.85).contains(&t) && matches!(kind, TackleKind::Dash | TackleKind::Block | TackleKind::Waist),
            Act::Dodge if r.evade == EvadeKind::Spin => t < 0.85 && matches!(kind, TackleKind::Waist | TackleKind::Block | TackleKind::Thigh),
            _ => false,
        }
    }
}

impl Sim {
    pub(crate) fn raider_act(&mut self, input: &Input, dt: f32) {
        let open = self.raider_can_act();
        {
            let w = &mut self.w;
            let r = w.rm();
            r.act_t += dt;
            r.safe_t = (r.safe_t - dt).max(0.0);
            r.primed_t = (r.primed_t - dt).max(0.0);
            r.awake_t = (r.awake_t - dt).max(0.0);
            let tired = matches!(r.act, Act::Struggle | Act::Dodge | Act::Leap | Act::Slide);
            if !tired {
                r.stamina = sat(r.stamina + T.stamina_regen * dt);
            }
            let glow = if r.awake_t > 0.0 || r.primed_t > 0.0 { 1.0 } else { r.charge * 0.9 };
            r.aura = toward(r.aura, glow, 5.0 * dt);
        }
        if !open {
            if self.phase == Phase::Intro {
                self.raider_run(&Input::default(), 0.0, dt);
            } else {
                self.settle(dt);
            }
            return;
        }
        if self.r().buf_awaken > 0 && self.meter[self.raiding as usize] >= 1.0 && !matches!(self.r().act, Act::Pinned | Act::Awaken) {
            self.awaken();
        }
        match self.r().act {
            Act::Move | Act::Ready => {
                if !self.raider_choices() {
                    self.raider_run(input, 1.0, dt);
                }
            }
            Act::Charge => self.charge_step(input, dt),
            Act::Strike => self.strike_step(input, dt),
            Act::Dodge | Act::Leap | Act::Slide => self.evade_step(dt),
            Act::Awaken | Act::Burst => {
                slide_to_rest(self.rm(), 14.0, dt);
                self.glide(dt);
                if self.r().act_t >= self.r().act_span {
                    self.rm().go(Act::Move);
                }
            }
            Act::Struggle | Act::Pinned => {}
            _ => self.rm().go(Act::Move),
        }
    }

    fn glide(&mut self, dt: f32) {
        let line = self.side_line();
        let r = self.rm();
        let step = r.vel * dt;
        r.pos += step;
        // Own momentum can lean on a line but only a deliberate push or a shove crosses it.
        let out = r.pos.z.abs() - (line - 0.08);
        if out > 0.0 && matches!(r.act, Act::Dodge | Act::Leap | Act::Slide | Act::Strike | Act::Awaken | Act::Burst) {
            r.pos.z -= out * r.pos.z.signum();
        }
        r.pos.x = r.pos.x.clamp(-T.court.half_length + 0.3, T.court.half_length - 0.08);
    }

    fn settle(&mut self, dt: f32) {
        let r = self.rm();
        if matches!(r.act, Act::Pinned) {
            return;
        }
        if r.y > 0.0 {
            r.y = (r.y - 4.0 * dt).max(0.0);
        }
        slide_to_rest(r, 12.0, dt);
        r.pos += r.vel * dt;
    }

    fn raider_run(&mut self, input: &Input, power: f32, dt: f32) {
        let stick = input.stick * power;
        let face = self.raider_face(stick);
        let line = self.side_line();
        let boost = if self.awake() { T.awake_speed } else { 1.0 };
        let r = self.rm();
        locomote(r, stick, face, &T.raider, boost, dt);
        // Footwork brakes for a line by itself; only leaning on it for a while steps over.
        let limit = |room: f32| T.edge_speed + libm::sqrtf(2.0 * T.raider.brake * (room - 0.2).max(0.0));
        let wide = limit(line - r.pos.z.abs());
        if r.vel.z * r.pos.z > 0.0 {
            r.vel.z = r.vel.z.clamp(-wide, wide);
        }
        r.vel.x = r.vel.x.min(limit(T.court.half_length - r.pos.x));
        self.glide(dt);
    }

    /// Chest stays on the danger while shuffling; a hard pull away turns and runs.
    fn raider_face(&mut self, stick: V2) -> f32 {
        let w = &self.w;
        let r = w.r();
        let yaw = r.yaw;
        let mut focus = None;
        let mut best = f32::MAX;
        for i in w.defenders() {
            let d = &w.p[i];
            if !d.active() || matches!(d.act, Act::Blown | Act::Down) {
                continue;
            }
            let gap = d.pos - r.pos;
            let dist = gap.len();
            let score = dist + wrap(gap.yaw() - yaw).abs() * 0.9 - d.intent * 0.5;
            if dist < T.focus_range && score < best {
                best = score;
                focus = Some(gap.yaw());
            }
        }
        let push = stick.len();
        let Some(focus) = focus else {
            return if push > 0.15 { stick.yaw() } else { yaw };
        };
        if push < 0.15 {
            return focus;
        }
        let off = wrap(stick.yaw() - focus);
        match off.abs() {
            a if a < 0.8 => wrap(focus + off * 0.6),
            a if a < 2.0 => wrap(focus + off * 0.65),
            _ if push > 0.72 => stick.yaw(),
            _ => focus,
        }
    }

    fn raider_choices(&mut self) -> bool {
        if self.r().buf_evade > 0 {
            self.start_evade();
            return true;
        }
        if self.r().buf_attack > 0 {
            let r = self.rm();
            r.buf_attack = 0;
            r.charge = 0.0;
            r.live = false;
            r.launched = false;
            r.hits = 0;
            r.target = NOBODY;
            r.power = 0.0;
            let hit = T.tap_startup_ticks as f32 * TICK;
            r.start(Act::Strike, hit + T.tap_active + T.tap_recover_miss, hit);
            let aim = self.aim();
            let range = T.tap_range + 0.5;
            if let Some(t) = self.pick(aim, range, PI, 0) {
                let limb = self.limb_for(t);
                let r = self.rm();
                r.target = t as i8;
                r.limb = limb;
            }
            return true;
        }
        false
    }

    fn aim(&self) -> V2 {
        let r = self.r();
        if r.wish.len() > 0.3 { r.wish.norm_or(r.facing()) } else { r.facing() }
    }

    pub(crate) fn limb_for(&self, t: usize) -> Limb {
        let r = self.r();
        let d = &self.p[t];
        let gap = d.pos - r.pos;
        let dist = gap.len();
        let f = r.facing();
        let right = gap.dot(f.right()) > 0.0;
        let behind = gap.norm_or(f).dot(f) < -0.35;
        let low = matches!(d.act, Act::Whiff | Act::Stagger) || d.act == Act::Windup && d.tackle == TackleKind::Ankle;
        match (dist > T.kick_from || behind || low, right) {
            (true, true) => Limb::FootR,
            (true, false) => Limb::FootL,
            (false, true) => Limb::HandR,
            (false, false) => Limb::HandL,
        }
    }

    fn charge_step(&mut self, input: &Input, dt: f32) {
        if self.r().buf_evade > 0 {
            self.rm().charge = 0.0;
            self.start_evade();
            return;
        }
        if !input.attack {
            self.launch_dash();
            return;
        }
        let before = self.r().charge;
        self.rm().charge = sat(before + dt / T.charge_time);
        if before < 1.0 && self.r().charge >= 1.0 {
            self.note(EventKind::ChargeFull);
        }
        self.raider_run(input, T.charge_speed, dt);
    }

    fn strike_step(&mut self, input: &Input, dt: f32) {
        let r = *self.r();
        if !r.launched {
            if r.buf_evade > 0 {
                self.start_evade();
                return;
            }
            if let Ok(t) = usize::try_from(r.target).map(|t| self.p[t].pos) {
                let to = (t - r.pos).yaw();
                self.rm().yaw = turn(r.yaw, to, 18.0 * dt);
            }
            let r = self.rm();
            slide_to_rest(r, 8.0, dt);
            if r.act_t >= r.act_hit {
                if r.primed_t > 0.0 || r.awake_t > 0.0 && input.attack && r.held_ticks >= T.hold_ticks {
                    r.charge = 1.0;
                    r.primed_t = 0.0;
                    self.launch_dash();
                } else if !input.attack {
                    self.launch_tap();
                } else if r.held_ticks >= T.hold_ticks {
                    r.go(Act::Charge);
                    r.charge = 0.08;
                    self.note(EventKind::ChargeStart);
                } else {
                    r.act_t = r.act_hit;
                }
            }
            self.glide(dt);
            return;
        }
        if r.live {
            self.strike_travel(dt);
        } else {
            let r = self.rm();
            let after = r.act_t - r.act_hit;
            slide_to_rest(r, if r.charge > 0.0 { 26.0 } else { 20.0 }, dt);
            let hit = r.hits != 0;
            let done = r.act_t >= r.act_span;
            if done || hit && after > 0.05 {
                r.charge = 0.0;
                if r.buf_evade > 0 || r.buf_attack > 0 {
                    r.go(Act::Move);
                    self.raider_choices();
                } else if done || input.stick.len() > 0.4 && after > 0.1 {
                    r.go(Act::Move);
                }
            } else if r.buf_evade > 0 && after > 0.09 {
                r.charge = 0.0;
                self.start_evade();
            }
            self.glide(dt);
        }
    }

    fn launch_tap(&mut self) {
        let aim = self.aim();
        let steering = self.r().wish.len() > 0.3;
        let range = T.tap_range * if self.awake() { T.awake_range } else { 1.0 };
        let target = self.pick(aim, range, if steering { 1.9 } else { PI }, 0);
        let mut dir = aim;
        let mut run = 0.7;
        if let Some(t) = target {
            let limb = self.limb_for(t);
            let gap = self.p[t].pos + self.p[t].vel * 0.07 - self.r().pos;
            let reach = if matches!(limb, Limb::HandL | Limb::HandR) { T.hand_reach } else { T.foot_reach };
            dir = gap.norm_or(aim);
            run = (gap.len() - reach).clamp(0.12, T.tap_lunge * if self.awake() { 1.7 } else { 1.0 });
            self.rm().limb = limb;
        }
        let r = self.rm();
        r.target = target.map_or(NOBODY, |t| t as i8);
        r.dir = dir;
        r.power = T.tap_power;
        r.travel = run;
        r.live = true;
        r.launched = true;
        r.vel = dir * (run / 0.085).clamp(3.0, T.tap_speed * 1.3);
        self.strike_note();
    }

    fn launch_dash(&mut self) {
        let charge = self.r().charge;
        let mut aim = self.aim();
        let home = aim.x < -0.6;
        let reach = lerp(T.dash_min, T.dash_max, charge) * if self.awake() { T.awake_range } else { 1.0 };
        let target = self.pick(aim, reach + 0.6, if home { 0.35 } else { 0.95 }, 0);
        if let Some(t) = target {
            aim = (self.p[t].pos + self.p[t].vel * 0.12 - self.r().pos).norm_or(aim);
        }
        let limb = target.map_or(Limb::HandR, |t| self.limb_for(t));
        let r = self.rm();
        r.charge = charge.max(0.05);
        r.dir = aim;
        r.power = lerp(0.5, 1.0, charge);
        r.target = target.map_or(NOBODY, |t| t as i8);
        r.limb = limb;
        r.hits = 0;
        r.travel = reach;
        r.live = true;
        r.launched = true;
        r.start(Act::Strike, reach / T.dash_speed + T.dash_recover_miss, 0.0);
        r.vel = aim * T.dash_speed;
        self.strike_note();
    }

    fn strike_travel(&mut self, dt: f32) {
        let dash = self.r().charge > 0.0;
        if dash {
            let r = *self.r();
            if let Some(t) = self.pick(r.dir, r.travel + 0.8, 0.75, r.hits) {
                let to = (self.p[t].pos - r.pos).yaw();
                let rm = self.rm();
                rm.dir = V2::from_yaw(turn(r.dir.yaw(), to, T.dash_steer * dt));
                rm.vel = rm.dir * T.dash_speed;
            }
        } else if let Ok(t) = usize::try_from(self.r().target) {
            let r = *self.r();
            let to = (self.p[t].pos - r.pos).yaw();
            let rm = self.rm();
            rm.dir = V2::from_yaw(turn(r.dir.yaw(), to, 8.0 * dt));
            rm.vel = rm.dir * r.vel.len();
        }
        let line = self.side_line();
        let r = self.rm();
        r.yaw = turn(r.yaw, r.dir.yaw(), 22.0 * dt);
        let step = r.vel.len() * dt;
        r.travel -= step;
        r.pos += r.dir * step;
        let edge = r.pos.x > T.court.half_length - 0.35 || r.pos.z.abs() > line - 0.25 && r.pos.z * r.dir.z > 0.0;
        if edge {
            r.pos.x = r.pos.x.min(T.court.half_length - 0.35);
            r.pos.z = r.pos.z.clamp(-line + 0.25, line - 0.25);
            r.travel = 0.0;
        }
        let at = *self.r();
        for i in self.defenders() {
            let d = self.p[i];
            if !d.active() || at.hits >> (i % TEAM) & 1 == 1 || !dash && at.hits != 0 {
                continue;
            }
            let gap = d.pos - at.pos;
            let dist = gap.len();
            let near = if dash {
                dist < T.dash_width + 0.1
            } else {
                let reach = if matches!(at.limb, Limb::HandL | Limb::HandR) { T.hand_reach } else { T.foot_reach };
                dist < reach + 0.08 && gap.norm_or(at.dir).dot(at.dir) > 0.4 && (at.target < 0 || at.target as usize == i || dist < 0.8)
            };
            let slipped = d.act == Act::Dodge && d.safe_t > 0.0 && !dash;
            // A committed tackle beats a touch, but never a charged strike.
            let beaten = d.act == Act::Tackle && !dash;
            if near && !slipped && !beaten {
                self.rm().hits |= 1 << (i % TEAM);
                let limb = if dash { self.limb_for(i) } else { at.limb };
                self.tag(i, at.power, limb);
                if !dash {
                    break;
                }
            }
        }
        let r = self.rm();
        let hit = r.hits != 0;
        let spent = r.travel <= 0.0 || !dash && (hit || r.act_t > r.act_hit + T.tap_active);
        if spent {
            r.live = false;
            let recover = match (dash, hit) {
                (true, true) => T.dash_recover_hit,
                (true, false) => T.dash_recover_miss,
                (false, true) => T.tap_recover_hit,
                (false, false) => T.tap_recover_miss,
            };
            r.act_hit = r.act_t;
            r.act_span = r.act_t + recover;
            r.vel = r.dir
                * if dash {
                    5.0
                } else if hit {
                    1.6
                } else {
                    3.2
                };
        }
    }

    pub(crate) fn tag(&mut self, i: usize, power: f32, limb: Limb) {
        let r = *self.r();
        let counter = matches!(self.p[i].act, Act::Windup | Act::Tackle);
        let power = sat(power + if counter { 0.25 } else { 0.0 } + if self.awake() { 0.2 } else { 0.0 });
        let dash = r.act == Act::Strike && r.charge > 0.0;
        let gap = (self.p[i].pos - r.pos).norm_or(r.facing());
        let dir = if dash { (r.dir + gap * 0.6).norm_or(gap) } else { gap };
        self.chain = if self.chain_t > 0.0 { self.chain.saturating_add(1) } else { 1 };
        self.chain_t = T.combo_window;
        self.touch(i);
        self.knock_out(i, dir, power);
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_tag);
        self.breath = (self.breath + T.breath_tag).min(T.breath);
        self.hit_stop(if counter {
            T.stop_counter
        } else if dash {
            T.stop_dash
        } else {
            T.stop_tap
        });
        let y = match limb {
            Limb::HandL | Limb::HandR => 1.25,
            _ => 0.95,
        };
        let e = Event { kind: EventKind::Tag, actor: r.id as i8, target: i as i8, limb, power, count: self.chain, pos: r.pos.lerp(self.p[i].pos, 0.8), y, dir, ..Event::default() };
        self.emit(e);
        self.shake_nerves(i);
    }

    pub(crate) fn note(&mut self, kind: EventKind) {
        let r = self.r();
        let e = Event { kind, actor: r.id as i8, target: NOBODY, pos: r.pos, y: r.y, ..Event::default() };
        self.emit(e);
    }

    fn strike_note(&mut self) {
        let r = self.r();
        let e = Event { kind: EventKind::Strike, actor: r.id as i8, target: r.target, limb: r.limb, power: r.power, pos: r.pos, dir: r.dir, ..Event::default() };
        self.emit(e);
    }

    fn start_evade(&mut self) {
        let r = *self.r();
        let stick = r.wish;
        let steering = stick.len() > 0.3;
        let threat = self.incoming().filter(|t| t.eta < 0.55);
        let mut kind = EvadeKind::Step;
        let mut dir = if steering { stick.norm_or(r.facing()) } else { -r.facing() };
        if let Some(t) = threat {
            let d = &self.p[t.from];
            let away = (r.pos - d.pos).norm_or(-r.facing());
            let side = away.right();
            let side = if side.dot(if steering { stick } else { v2(-1.0, -r.pos.z.signum() * 0.7) }) < 0.0 { -side } else { side };
            kind = match d.tackle {
                TackleKind::Ankle => EvadeKind::Leap,
                TackleKind::Dash => EvadeKind::Slide,
                TackleKind::Thigh => EvadeKind::Step,
                TackleKind::Waist | TackleKind::Block => EvadeKind::Spin,
            };
            dir = match (steering, kind) {
                (true, EvadeKind::Leap | EvadeKind::Slide) => stick.norm_or(side),
                (true, _) if stick.norm_or(side).dot(away).abs() < 0.8 => stick.norm_or(side),
                (false, EvadeKind::Leap | EvadeKind::Slide) => (side * 0.6 - away).norm_or(side),
                _ => (side + away * 0.35).norm_or(side),
            };
        } else if steering && self.pick(dir, 1.7, 0.7, 0).is_some() {
            kind = EvadeKind::Spin;
        }
        // Keep the escape on the mat: slide along a line instead of over it.
        let line = self.side_line() - 0.4;
        if (r.pos.z + dir.z * 1.8).abs() > line && dir.z * r.pos.z > 0.0 {
            dir = v2(if dir.x.abs() < 0.2 { -1.0 } else { dir.x }, dir.z * 0.15).norm_or(v2(-1.0, 0.0));
        }
        let fresh = r.stamina >= T.evade_stamina * 0.9;
        let shape = evade_shape(kind);
        let phantom = threat.is_some_and(|t| t.eta <= T.phantom_window) && fresh && self.phantom == 0;
        let r = self.rm();
        r.buf_evade = 0;
        r.stamina = (r.stamina - T.evade_stamina).max(0.0);
        r.evade = kind;
        r.dir = dir;
        r.charge = 0.0;
        r.live = false;
        r.travel = 0.0;
        r.power = if fresh { 1.0 } else { 0.7 };
        r.target = threat.map_or(NOBODY, |t| t.from as i8);
        r.safe_t = r.safe_t.max(if fresh { shape.safe } else { 0.0 });
        let act = match kind {
            EvadeKind::Leap => Act::Leap,
            EvadeKind::Slide => Act::Slide,
            _ => Act::Dodge,
        };
        r.start(act, shape.span, 0.0);
        self.note(if kind == EvadeKind::Leap && threat.is_some() { EventKind::LeapOver } else { EventKind::Dodge });
        if phantom {
            self.start_phantom(threat.map_or(0, |t| t.from));
        }
    }

    fn start_phantom(&mut self, from: usize) {
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_phantom);
        self.phantom = T.phantom_ticks;
        self.slow = 0;
        self.hit_stop(T.stop_phantom);
        let r = self.rm();
        r.safe_t = r.safe_t.max(T.phantom_safe);
        r.primed_t = T.primed;
        let pos = r.pos;
        let id = r.id as i8;
        self.emit(Event { kind: EventKind::Phantom, actor: id, target: from as i8, pos, ..Event::default() });
        for i in self.defenders() {
            self.p[i].brain.nerve *= 0.5;
        }
        if self.p[from].act == Act::Windup {
            let aim = pos - self.p[from].pos;
            self.commit(from, aim);
        }
    }

    fn evade_step(&mut self, dt: f32) {
        let r = self.rm();
        let shape = evade_shape(r.evade);
        let t = sat(r.act_t / r.act_span);
        let glide = if r.evade == EvadeKind::Leap { 1.0 } else { 1.7 - 1.4 * t };
        r.vel = r.dir * (shape.distance / shape.span * glide * r.power);
        r.y = 4.0 * shape.height * t * (1.0 - t);
        if r.evade == EvadeKind::Slide {
            r.yaw = turn(r.yaw, r.dir.yaw(), 14.0 * dt);
        }
        let cancel = if r.primed_t > 0.0 { 0.35 } else { 0.62 };
        let act_out = r.buf_attack > 0 && t > cancel || r.buf_evade > 0 && t > 0.88;
        if t >= 1.0 || act_out {
            r.y = 0.0;
            r.vel = r.vel.clamp_len(T.raider.side);
            r.go(Act::Move);
            if act_out {
                self.raider_choices();
            }
        }
        self.glide(dt);
    }

    fn awaken(&mut self) {
        let side = self.raiding as usize;
        self.meter[side] = 0.0;
        self.breath = (self.breath + T.breath * 0.5).min(T.breath);
        if self.r().act == Act::Struggle {
            self.throw_off(true);
        }
        let r = self.rm();
        r.buf_awaken = 0;
        r.awake_t = T.awake_time;
        r.y = 0.0;
        r.live = false;
        r.travel = 0.0;
        r.charge = 0.0;
        r.stamina = 1.0;
        r.start(Act::Awaken, 0.55, 0.3);
        self.slow = 26;
        self.slow_flow = 0.45;
        self.note(EventKind::Awaken);
        for i in self.defenders() {
            self.p[i].brain.nerve *= 0.3;
        }
    }
}

fn evade_shape(k: EvadeKind) -> &'static Evade {
    static S: [Evade; 4] = [T.step, T.spin, T.leap, T.slide];
    &S[k as usize]
}
