use crate::kinds::*;
use crate::math::*;
use crate::step::{locomote, slide_to_rest};
use crate::tune::{Evade, Gait, T};
use crate::world::*;

/// How close to a line his own feet will take him.
const WALL: f32 = 0.06;

#[derive(Clone, Copy)]
pub(crate) struct Incoming {
    pub from: usize,
    pub eta: f32,
}

impl World {
    /// Soonest tackle that will arrive within `within` seconds if nothing changes.
    pub(crate) fn incoming(&self, within: f32) -> Option<Incoming> {
        let r = self.r();
        let mut best: Option<Incoming> = None;
        for i in self.defenders() {
            let d = &self.p[i];
            if !d.active() {
                continue;
            }
            let hold = T.hold(d.tackle);
            let gap = r.pos - d.pos;
            let dist = gap.len();
            let run = (dist - hold.reach).max(0.0) / hold.speed;
            let eta = match d.act {
                Act::Windup if dist < hold.range + 0.9 => (d.act_span - d.act_t).max(0.0) + run,
                Act::Tackle if d.clasp > 0 => 0.0,
                Act::Tackle if d.live => {
                    let along = gap.dot(d.dir);
                    if along < 0.0 || (gap - d.dir * along).len() > hold.reach + 0.35 {
                        continue;
                    }
                    run
                }
                _ => continue,
            };
            if eta < within && best.is_none_or(|b| eta < b.eta) {
                best = Some(Incoming { from: i, eta });
            }
        }
        best
    }

    /// How surely a touch would find man `i` now. A set man at full stretch may hop out of it; one off balance, pinned or looking away cannot.
    pub fn opening(&self, i: usize) -> f32 {
        let d = &self.p[i];
        let gap = self.r().pos - d.pos;
        if !d.active() || matches!(d.act, Act::Hold | Act::Down | Act::Rise) || d.act == Act::Dodge && d.safe_t > 0.0 {
            return 0.0;
        }
        let sees = d.facing().dot(gap.norm_or(d.facing())) > 0.2;
        // A man already going for him will take hold of the hand that touches him.
        if matches!(d.act, Act::Windup | Act::Tackle) {
            return if self.r().burst_t > 0.0 || self.r().rushed { 0.12 } else { 0.3 };
        }
        if d.burst_t > 0.0 || d.open_t > 0.0 {
            return 1.0;
        }
        // A person who is already stepping away from the hand may get out of its reach; standing there he will not.
        if d.human && d.act == Act::Move && sees && d.vel.dot(gap.norm_or(V2::ZERO)) < -1.0 {
            return lerp(1.0, 0.3, ramp(gap.len(), 1.1, 1.6));
        }
        if d.human || self.guided() || d.act != Act::Move || !sees {
            return 1.0;
        }
        let pinned = ramp(T.court.half_length - d.pos.x, 1.0, 0.4).max(ramp(self.side_line() - d.pos.z.abs(), 0.6, 0.25));
        let wary = 1.0 + T.wiser[0] * self.hands as f32 + T.wiser[1] * ramp(self.squad.rush_t, 0.1, 0.4);
        // The bait man is only waiting for the hand.
        let (wary, pinned) = if d.baiting { (wary * 1.4, 0.0) } else { (wary, pinned) };
        // The fewer they are, the more court each has to watch.
        let spread = lerp(T.thin, 1.0, (self.active() as f32 - 3.0) / 4.0);
        let caught_short = if self.r().burst_t > 0.0 || self.r().rushed { T.burst_slip } else { 1.0 };
        1.0 - (T.level(self.config.difficulty).slip * caught_short * spread * wary * ramp(gap.len(), 0.8, 1.4) * (1.0 - 0.5 * pinned)).min(0.95)
    }

    /// Whom a touch thrown now would go for: the man off balance first, then the nearest along his look or the stick.
    pub(crate) fn touchable(&self) -> Option<usize> {
        // One touch is the lesson, so a player who keeps pressing cannot clear the mat and be left waiting for nobody.
        if self.guided() && self.tags > 0 {
            return None;
        }
        let r = self.r();
        // A person touches the man he looks at.
        let wish = r.wish.norm_or(V2::ZERO);
        let score = |i: usize| {
            let gap = self.p[i].pos - r.pos;
            gap.len() - gap.norm_or(V2::ZERO).dot(wish) * 0.35 - if self.p[i].act == Act::Stagger { 0.6 } else { 0.0 }
        };
        self.defenders()
            .filter(|&i| self.opening(i) > 0.0 && (self.p[i].pos - r.pos).len() < T.touch_range + if r.burst_t > 0.0 { T.burst_reach } else { 0.0 })
            .min_by(|&a, &b| score(a).total_cmp(&score(b)))
    }

    pub fn mark_now(&self) -> i8 {
        if self.phase != Phase::Raid || matches!(self.r().act, Act::Struggle | Act::Pinned) { NOBODY } else { self.touchable().map_or(NOBODY, |t| t as i8) }
    }

    pub(crate) fn immune(&self, kind: TackleKind) -> bool {
        let r = self.r();
        let t = r.act_t / r.act_span.max(0.01);
        let low = matches!(kind, TackleKind::Ankle | TackleKind::Thigh);
        r.safe_t > 0.0
            || match r.act {
                Act::Leap => low && (0.05..0.9).contains(&t),
                Act::Slide => !low && (0.05..0.95).contains(&t),
                _ => false,
            }
    }

    fn limb_for(&self, t: usize) -> Limb {
        let r = self.r();
        let gap = self.p[t].pos - r.pos;
        let f = r.facing();
        let right = gap.dot(f.right()) > 0.0;
        let behind = gap.norm_or(f).dot(f) < -0.35;
        let sprints = r.vel.len() > T.kick_pace;
        match (gap.len() > T.kick_from && !sprints || behind, right) {
            (true, true) => Limb::FootR,
            (true, false) => Limb::FootL,
            (false, true) => Limb::HandR,
            (false, false) => Limb::HandL,
        }
    }
}

fn reach_of(limb: Limb) -> f32 {
    if matches!(limb, Limb::HandL | Limb::HandR) { T.hand_reach } else { T.foot_reach }
}

impl Sim {
    pub(crate) fn raider_act(&mut self, input: &Input, dt: f32) {
        let r = self.rm();
        r.act_t += dt;
        r.safe_t = (r.safe_t - dt).max(0.0);
        r.open_t = (r.open_t - dt).max(0.0);
        if matches!(r.act, Act::Move | Act::Strike | Act::Feint) {
            r.stamina = sat(r.stamina + T.stamina_regen * dt);
        }
        if self.phase != Phase::Raid {
            self.settle(dt);
            return;
        }
        match self.r().act {
            Act::Move if self.r().burst_t > 0.0 => self.burst_step(dt),
            Act::Move => {
                if self.r().open_t > 0.0 || !self.raider_choices() {
                    self.raider_run(input.stick, dt);
                }
            }
            Act::Strike => self.strike_step(input, dt),
            Act::Feint => {
                // His feet keep moving under the fake.
                self.raider_run(input.stick * 0.6, dt);
                let r = self.rm();
                if r.act_t >= r.act_hit && !r.hit {
                    r.hit = true;
                    self.sell_feint();
                }
                let r = self.r();
                if r.buf_dodge > 0 && r.act_t > 0.08 || r.act_t >= r.act_span {
                    self.rm().go(Act::Move);
                    self.raider_choices();
                }
            }
            Act::Dodge | Act::Leap | Act::Slide => self.dodge_step(dt),
            Act::Struggle | Act::Pinned => {}
            _ => self.rm().go(Act::Move),
        }
    }

    fn settle(&mut self, dt: f32) {
        let r = self.rm();
        if r.act == Act::Pinned {
            return;
        }
        r.y = (r.y - 4.0 * dt).max(0.0);
        slide_to_rest(r, 9.0, dt);
        r.pos += r.vel * dt;
        r.pos.x = r.pos.x.clamp(0.3 - T.court.half_length, T.court.half_length + 0.5);
    }

    fn glide(&mut self, dt: f32) {
        let line = self.side_line();
        let kept_in = self.guided() && self.lesson != Lesson::Home && self.crossed;
        let r = self.rm();
        r.pos += r.vel * dt;
        r.pos.x = r.pos.x.max(if kept_in { 2.6 } else { 0.3 - T.court.half_length });
        if r.lean >= 1.0 {
            return;
        }
        // His own momentum never carries him over a line, whatever he is doing.
        if r.pos.z.abs() > line - WALL {
            r.pos.z = (line - WALL) * r.pos.z.signum();
            if r.vel.z * r.pos.z > 0.0 {
                r.vel.z = 0.0;
            }
        }
        if r.pos.x > T.court.half_length - WALL {
            r.pos.x = T.court.half_length - WALL;
            r.vel.x = r.vel.x.min(0.0);
        }
    }

    fn raider_run(&mut self, stick: V2, dt: f32) {
        let line = self.side_line();
        let guided = self.guided();
        let push = stick.len();
        let homeward = push > 0.5 && stick.x < -0.4 * push;
        let prowl = if self.r().human {
            let Gait { forward, side, back, .. } = T.prowl;
            Gait { forward: lerp(forward * T.quick, T.stride, ramp(self.nearest(), 2.8, 4.6)), side: side * T.quick, back: back * T.quick, ..T.prowl }
        } else {
            T.prowl
        };
        let ahead = if self.r().human && !guided { self.chest(stick) } else { self.eyes() };
        let pace = self.pace(self.w.raider as usize);
        let r = self.rm();
        r.home_t = if homeward { r.home_t + dt } else { 0.0 };
        // A short pull back is a step back with his eyes on them; holding it turns him round. Once he runs he may bend his run either way.
        r.running = if r.running { push > 0.5 && stick.x < 0.35 * push } else { r.home_t > T.turn_home };
        let (gait, face) = if r.running { (T.sprint, stick.yaw()) } else { (prowl, ahead) };
        locomote(r, stick, face, &gait.times(pace), 9.0, dt);
        let mut lean = 0.0f32;
        if line - r.pos.z.abs() < WALL + 0.06 {
            lean = stick.z * r.pos.z.signum();
        }
        if T.court.half_length - r.pos.x < WALL + 0.06 {
            lean = lean.max(stick.x);
        }
        // Only a long, deliberate push straight at a line steps over it.
        r.lean = if lean > T.lean_push && !guided { (r.lean + dt / T.lean_time).min(1.0) } else { toward(r.lean, 0.0, 4.0 * dt) };
        let limit = |room: f32| T.edge_speed + libm::sqrtf(2.0 * T.sprint.brake * (room - 0.15).max(0.0));
        let wide = limit(line - r.pos.z.abs());
        if r.vel.z * r.pos.z > 0.0 {
            r.vel.z = r.vel.z.clamp(-wide, wide);
        }
        r.vel.x = r.vel.x.min(limit(T.court.half_length - r.pos.x));
        self.glide(dt);
    }

    fn nearest(&self) -> f32 {
        let at = self.r().pos;
        self.defenders().filter(|&i| self.p[i].active()).map(|i| (self.p[i].pos - at).len()).fold(9.0, f32::min)
    }

    /// Where a person's raider turns his chest: the way he goes, kept partly on the man nearest him while he shuffles about.
    fn chest(&self, stick: V2) -> f32 {
        let r = self.r();
        let near = self.defenders().filter(|&i| self.p[i].active()).map(|i| self.p[i].pos - r.pos).min_by(|a, b| a.len().total_cmp(&b.len()));
        let push = stick.len();
        let Some(gap) = near.filter(|g| g.len() < T.focus) else {
            return if push > 0.15 { stick.yaw() } else { r.yaw };
        };
        let on = gap.yaw();
        if push < 0.15 {
            return on;
        }
        let off = wrap(stick.yaw() - on);
        if off.abs() < 2.0 {
            wrap(on + off * 0.65)
        } else if push > 0.72 {
            stick.yaw()
        } else {
            on
        }
    }

    /// Where a prowling raider looks: up the court, and at the men nearest him.
    fn eyes(&self) -> f32 {
        let r = self.r();
        if self.guided()
            && let Some(h) = self.captain()
        {
            let to = (self.p[h].pos - r.pos).yaw();
            return if self.lesson == Lesson::Open { to + PI } else { to };
        }
        let mut look = v2(1.6, 0.0);
        for i in self.defenders() {
            let d = &self.p[i];
            if d.active() {
                let gap = d.pos - r.pos;
                let near = ramp(gap.len(), 4.0, 1.4);
                look += gap.norm_or(V2::ZERO) * (near * near * if matches!(d.act, Act::Windup | Act::Stagger) { 3.0 } else { 1.5 });
            }
        }
        let yaw = look.yaw();
        yaw.clamp(-1.5, 1.5)
    }

    /// A dash runs on until a touch or a dodge comes out of it.
    fn burst_step(&mut self, dt: f32) {
        if self.r().buf_dodge > 0 {
            let clean = self.r().burst_t <= T.burst_dodge;
            self.rm().burst_t = 0.0;
            self.start_dodge(clean);
        } else if self.r().buf_touch > 0 && self.touchable().is_some() {
            self.raider_choices();
        } else {
            self.burst_run(self.w.raider as usize, dt);
            self.glide(dt);
        }
    }

    fn raider_choices(&mut self) -> bool {
        if self.r().buf_dodge > 0 {
            self.start_dodge(false);
            return true;
        }
        if self.may_burst(self.w.raider as usize) {
            self.start_burst(self.w.raider as usize);
            return true;
        }
        if self.r().buf_touch == 0 {
            return false;
        }
        let target = self.touchable();
        let limb = target.map_or(if self.r().wish.z < 0.0 { Limb::HandL } else { Limb::HandR }, |t| self.limb_for(t));
        let aim = target.map_or(self.r().facing(), |t| (self.p[t].pos - self.r().pos).norm_or(V2::ZERO));
        let r = self.rm();
        r.buf_touch = 0;
        r.hit = false;
        r.live = false;
        r.lean = 0.0;
        r.running = false;
        r.home_t = 0.0;
        r.dir = aim;
        r.limb = limb;
        r.rushed = r.burst_t > 0.0;
        r.burst_t = 0.0;
        r.target = target.map_or(NOBODY, |t| t as i8);
        if target.is_some() {
            r.start(Act::Strike, T.touch_startup + T.touch_active + T.touch_recover[1], T.touch_startup);
        } else {
            r.start(Act::Feint, T.feint_span, T.feint_hit);
            self.note(EventKind::Feint);
        }
        true
    }

    fn strike_step(&mut self, input: &Input, dt: f32) {
        let r = *self.r();
        let target = r.target.max(0) as usize;
        if self.lesson == Lesson::Reach && self.p[target].act != Act::Dodge && !r.live && !r.hit {
            self.lesson_reach(target);
            return;
        }
        if !r.live && r.act_t < r.act_hit {
            self.raider_run(input.stick * 0.7, dt);
            return;
        }
        if !r.live && r.act_t < r.act_hit + dt * 1.5 && r.travel == 0.0 {
            let open = self.opening(target);
            if self.p[target].act == Act::Move && !self.w.rng.chance(open) {
                hop_back(&mut self.p[target], r.pos);
            }
            let r = self.rm();
            r.live = true;
            r.travel = T.touch_range - T.hand_reach + if r.rushed { 0.1 + T.burst_reach } else { 0.1 };
            let r = *self.r();
            self.emit(Event { kind: EventKind::Strike, actor: r.id as i8, target: r.target, limb: r.limb, power: 0.5, pos: r.pos, dir: r.dir, ..Event::default() });
        }
        if self.r().live {
            let gap = self.p[target].pos - self.r().pos;
            let r = self.rm();
            r.dir = V2::from_yaw(turn(r.dir.yaw(), gap.yaw(), 8.0 * dt));
            r.yaw = turn(r.yaw, r.dir.yaw(), 14.0 * dt);
            let near = gap.len() < reach_of(r.limb);
            r.vel = r.dir * if near { 1.0 } else { T.touch_speed };
            r.travel -= r.vel.len() * dt;
            self.glide(dt);
            let gap = self.p[target].pos - self.r().pos;
            let slipped = self.opening(target) == 0.0 || self.guided() && self.led();
            let touched = gap.len() < reach_of(self.r().limb) + 0.05 && !slipped;
            // He ran straight at a man who was coming to meet him: the hand is taken.
            if touched && self.r().rushed && matches!(self.p[target].act, Act::Windup | Act::Tackle) && !self.w.rng.chance(self.opening(target)) {
                self.grab(target);
            } else if touched {
                self.tag(target);
                let r = self.rm();
                r.hit = true;
                r.live = false;
                r.act_hit = r.act_t;
                r.act_span = r.act_t + T.touch_recover[0];
                r.vel = r.dir * 0.8;
            } else if self.r().travel <= 0.0 || self.r().act_t > T.touch_startup + T.touch_active {
                let r = self.rm();
                r.live = false;
                r.act_hit = r.act_t;
                r.act_span = r.act_t + T.touch_recover[1] + if r.rushed { 0.2 } else { 0.0 };
                r.vel = r.dir * 1.6;
                if self.p[target].human && self.p[target].act == Act::Dodge {
                    self.stoke(target, T.fire[7]);
                }
            }
            return;
        }
        let r = self.rm();
        slide_to_rest(r, 12.0, dt);
        let after = r.act_t - r.act_hit;
        let done = r.act_t >= r.act_span || r.hit && after > 0.08 && input.stick.len() > 0.4;
        if done || r.buf_dodge > 0 && after > if r.hit { 0.04 } else { 0.25 } {
            r.travel = 0.0;
            r.rushed = false;
            r.go(Act::Move);
            // The turn for home starts the moment the touch lands.
            r.home_t = if r.wish.x < -0.4 { T.turn_home } else { 0.0 };
            self.raider_choices();
        }
        self.glide(dt);
    }

    fn tag(&mut self, i: usize) {
        let r = *self.r();
        let dir = (self.p[i].pos - r.pos).norm_or(r.facing());
        self.touch(i);
        self.hands += 1;
        let deep = if r.pos.x > T.court.baulk { T.fire[2] } else { 0.0 };
        self.stoke(r.id as usize, T.fire[1] + deep + if r.rushed { T.fire[3] } else { 0.0 });
        let y = if matches!(r.limb, Limb::HandL | Limb::HandR) { 1.2 } else { 0.7 };
        let combo = self.hands;
        self.hit_stop(T.stop_touch);
        self.emit(Event {
            kind: EventKind::Tag,
            actor: r.id as i8,
            target: i as i8,
            limb: r.limb,
            power: 0.5,
            count: combo,
            pos: r.pos.lerp(self.p[i].pos, 0.8),
            y,
            dir,
            ..Event::default()
        });
        // A man already going for him does not stop for a hand, he takes hold of it: he is out only if the raider gets home.
        let p = &mut self.p[i];
        match p.act {
            Act::Windup => p.act_t = p.act_span,
            Act::Tackle => {}
            _ => p.stand_down(dir),
        }
        self.answer_touch();
    }

    pub(crate) fn note(&mut self, kind: EventKind) {
        let r = self.r();
        let e = Event { kind, actor: r.id as i8, target: NOBODY, pos: r.pos, y: r.y, ..Event::default() };
        self.emit(e);
    }

    /// `clean` when it comes out of the end of a dash.
    fn start_dodge(&mut self, clean: bool) {
        let r = *self.r();
        let stick = r.wish;
        let steering = stick.len() > 0.3;
        let lesson = self.guided() && self.release_lesson_tackle();
        let threat = self.incoming(0.75);
        let mut act = Act::Dodge;
        let mut dir = if steering { stick.norm_or(r.facing()) } else { v2(-1.0, 0.0) };
        if let Some(t) = threat {
            let d = &self.p[t.from];
            let away = (r.pos - d.pos).norm_or(-r.facing());
            let to_middle = v2(0.0, -r.pos.z.signum());
            let side = away.right();
            let side = if side.dot(if steering { stick } else { to_middle * 0.6 + v2(-0.8, 0.0) }) < 0.0 { -side } else { side };
            let chained = usize::try_from(d.link).ok();
            act = match d.tackle {
                TackleKind::Block if chained.is_some() => Act::Slide,
                TackleKind::Ankle => Act::Leap,
                _ => Act::Dodge,
            };
            dir = match act {
                // Under the joined hands, between the two of them.
                Act::Slide => {
                    let mate = chained.map_or(d.pos, |m| self.p[m].pos);
                    (d.pos.lerp(mate, 0.5) - r.pos).norm_or(-away)
                }
                Act::Leap if steering => stick.norm_or(side),
                Act::Leap => (side * 0.6 + v2(-0.8, 0.0)).norm_or(side),
                _ if steering && stick.norm_or(side).dot(away).abs() < 0.75 => stick.norm_or(side),
                _ => (side + away * 0.3).norm_or(side),
            };
        }
        let line = self.side_line() - 0.4;
        if (r.pos.z + dir.z * 1.6).abs() > line && dir.z * r.pos.z > 0.0 && act != Act::Slide {
            // Along the line then, and never over the midline by accident.
            let along = if r.pos.x < 2.6 { 1.0 } else { -1.0 };
            dir = v2(if dir.x.abs() < 0.2 { along } else { dir.x }, dir.z * 0.1).norm_or(v2(-1.0, 0.0));
        }
        let fresh = clean || r.stamina >= T.dodge_stamina * 0.8;
        let shape = dodge_shape(act);
        let perfect = fresh && threat.is_some_and(|t| t.eta <= T.level(self.config.difficulty).perfect * if self.awake(self.w.raider as usize) { T.awake_perfect } else { 1.0 });
        let r = self.rm();
        r.buf_dodge = 0;
        r.lean = 0.0;
        r.stamina = (r.stamina
            - if perfect || clean {
                0.0
            } else if threat.is_some() {
                T.dodge_stamina
            } else {
                T.dodge_idle
            })
        .max(0.0);
        r.dir = dir;
        r.live = false;
        r.travel = 0.0;
        r.running = false;
        r.target = threat.map_or(NOBODY, |t| t.from as i8);
        r.safe_t = if lesson {
            1.0
        } else if fresh {
            if clean { shape.safe.max(T.burst.safe) } else { shape.safe }
        } else {
            0.0
        };
        r.start(act, shape.span, 0.0);
        self.note(match act {
            Act::Leap => EventKind::LeapOver,
            Act::Slide => EventKind::Dubki,
            _ => EventKind::Dodge,
        });
        if let Some(t) = threat
            && (perfect || lesson)
        {
            self.p[t.from].sprawl = true;
            if clean {
                self.wrong_foot(t.from);
            }
            let me = self.raider as usize;
            self.stoke(me, T.fire[0]);
            self.slow = T.slow_ticks;
            self.slow_flow = T.slow_flow;
            self.slow_pace = T.slow_pace;
            let (id, pos) = (self.raider as i8, self.r().pos);
            self.emit(Event { kind: EventKind::Perfect, actor: id, target: t.from as i8, pos, ..Event::default() });
        }
    }

    fn dodge_step(&mut self, dt: f32) {
        let r = self.rm();
        let shape = dodge_shape(r.act);
        let t = sat(r.act_t / r.act_span);
        r.vel = r.dir * (shape.distance / shape.span * (1.35 - 0.7 * t));
        r.y = if r.act == Act::Leap { T.hop_height * 4.0 * t * (1.0 - t) } else { 0.0 };
        self.glide(dt);
        let r = self.rm();
        if t >= 1.0 {
            r.y = 0.0;
            r.go(Act::Move);
            // Homeward he comes out of it at a run.
            r.running = r.wish.x < -0.3 && r.wish.len() > 0.5;
            if r.running {
                r.vel = r.wish.norm_or(r.dir) * T.sprint.forward * 0.85;
            }
            self.raider_choices();
        }
    }
}

fn dodge_shape(act: Act) -> Evade {
    match act {
        Act::Leap => T.hop,
        Act::Slide => T.dubki,
        _ => T.cut,
    }
}

/// He jumps out of reach of a hand: a set man because he sees it coming, a person because he thinks it is.
pub(crate) fn hop_back(p: &mut Player, from: V2) {
    p.burst_t = 0.0;
    let away = (p.pos - from).norm_or(v2(1.0, 0.0));
    p.dir = if p.human && p.wish.len() > 0.3 { p.wish.norm_or(away) } else { away };
    p.buf_dodge = 0;
    // Tired legs still move him, but no longer out of a hand that is already there.
    p.safe_t = if p.stamina > 0.25 { T.hop_safe } else { 0.0 };
    p.stamina = (p.stamina - T.hop_stamina).max(0.0);
    p.live = false;
    p.start(Act::Dodge, 0.3, 0.0);
}

impl Player {
    /// Hand up: he has been touched and takes no more part.
    pub(crate) fn stand_down(&mut self, dir: V2) {
        self.spent = true;
        self.live = false;
        self.clasp = 0;
        self.baiting = false;
        self.intent = 0.0;
        self.dir = dir;
        self.vel = dir * 1.2;
        self.go(Act::Touched);
    }
}
