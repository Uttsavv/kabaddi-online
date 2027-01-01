use crate::defender::{hop, hop_way};
use crate::kinds::*;
use crate::math::*;
use crate::sense::in_sight;
use crate::step::{drive, locomote, slide_to_rest, swing_round};
use crate::tune::{Evade, Gait, T, TICK, shared};
use crate::world::*;

/// How close to a line his own feet will take him.
const WALL: f32 = 0.06;
/// Where his hips are when a raider on his feet is home.
pub(crate) const HOME_LINE: f32 = 0.12;

#[derive(Clone, Copy)]
pub(crate) struct Incoming {
    pub from: usize,
    pub eta: f32,
}

/// What is about to land on the man a person is steering, and what can still be done about it.
#[derive(Clone, Copy)]
pub(crate) struct Warning {
    pub from: usize,
    pub eta: f32,
    /// A dodge pressed now is a clean one.
    pub clean: bool,
    /// His own touch or grab would still get there first.
    pub beat: bool,
}

impl World {
    pub(crate) fn warning(&self) -> Option<Warning> {
        if self.phase != Phase::Raid {
            return None;
        }
        let r = self.r();
        let window = T.level(self.config.difficulty).phantom_window;
        if r.human {
            if matches!(r.act, Act::Struggle | Act::Pinned) {
                return None;
            }
            let Incoming { from, eta } = self.incoming()?;
            let d = &self.p[from];
            let lands = d.act_t + f32::from(T.tap_startup_ticks) * TICK + T.tap_active * 0.35;
            let beat = self.mark == from as i8 && d.act == Act::Windup && lands < d.act_span * T.set_late;
            return Some(Warning { from, eta, clean: eta <= window && r.stamina >= T.evade_stamina * 0.9 && r.stale_t == 0.0, beat });
        }
        let me = usize::try_from(r.target).ok().filter(|&i| self.p[i].human && self.p[i].active() && !self.p[i].touched)?;
        if r.act != Act::Strike || r.launched && !r.live {
            return None;
        }
        let gap = (self.p[me].pos - r.pos).len();
        let travel = (gap - T.hand_reach).max(0.0) / T.tap_speed;
        let eta = if r.launched { 0.0 } else { (r.act_hit - r.act_t).max(0.0) } + travel;
        let clean = eta <= T.slip_safe && self.p[me].stamina >= T.slip_fresh;
        Some(Warning { from: self.raider as usize, eta, clean, beat: !r.launched && gap < T.tackle[1].range && eta > T.quick_windup + 2.0 * TICK })
    }

    /// The way the man a person steers goes if he dodges now.
    pub(crate) fn dodge_way(&self) -> V2 {
        let r = self.r();
        if self.phase != Phase::Raid {
            return V2::ZERO;
        }
        if !r.human {
            return self.defenders().find(|&i| self.p[i].human && self.p[i].active() && self.p[i].act == Act::Move).map_or(V2::ZERO, |i| hop_way(&self.p[i], r.pos));
        }
        let threat = self.threat_to_dodge();
        if matches!(r.act, Act::Struggle | Act::Pinned) || threat.is_none() && r.wish.len() <= 0.3 { V2::ZERO } else { self.escape(threat).1 }
    }

    /// Where a sidestep with no direction asked for does most good: clear of hands, inside the lines, toward home once a touch is owed.
    fn best_escape(&self, from: Option<usize>) -> V2 {
        let r = self.r();
        let mut best = -r.facing();
        let mut top = f32::MIN;
        let line = self.side_line() - 0.35;
        for k in 0..16 {
            let way = V2::from_yaw(k as f32 * TAU / 16.0);
            let to = r.pos + way * 2.0;
            let mut score = -way.x * if self.tags > 0 || self.bonus { 0.8 } else { 0.25 };
            score -= 3.0 * ((to.z.abs() - line).max(0.0) + (to.x - T.court.half_length + 0.4).max(0.0));
            for i in self.defenders() {
                let d = &self.p[i];
                if !d.active() || matches!(d.act, Act::Blown | Act::Down) {
                    continue;
                }
                score -= 1.6 * ramp((d.pos - to).len(), 2.2, 0.5);
                let near = d.pos - r.pos;
                score -= 0.8 * ramp(near.len(), 2.0, 0.8) * way.dot(near.norm_or(way)).max(0.0);
            }
            if let Some(i) = from {
                score -= 1.5 * way.dot((r.pos - self.p[i].pos).norm_or(way)).abs();
            }
            if score > top {
                top = score;
                best = way;
            }
        }
        best
    }

    fn threat_to_dodge(&self) -> Option<Incoming> {
        self.incoming().filter(|t| t.eta < 0.55)
    }

    fn escape(&self, threat: Option<Incoming>) -> (EvadeKind, V2) {
        let r = self.r();
        let stick = r.wish;
        let steering = stick.len() > 0.3;
        let mut kind = EvadeKind::Step;
        let mut dir = if steering { stick.norm_or(r.facing()) } else { self.best_escape(threat.map(|t| t.from)) };
        if let Some(t) = threat {
            let d = &self.p[t.from];
            let away = (r.pos - d.pos).norm_or(-r.facing());
            let side = away.right();
            let side = if side.dot(if steering { stick } else { dir }) < 0.0 { -side } else { side };
            kind = match d.tackle {
                TackleKind::Ankle => EvadeKind::Leap,
                TackleKind::Thigh => EvadeKind::Step,
                TackleKind::Waist | TackleKind::Block | TackleKind::Dash => EvadeKind::Spin,
            };
            dir = match (steering, kind) {
                (true, EvadeKind::Leap) => stick.norm_or(side),
                // A person goes where he steers, and past the man when that is straight at him.
                (true, _) if r.human && stick.norm_or(side).dot(away) > -0.8 => stick.norm_or(side),
                (true, _) if stick.norm_or(side).dot(away).abs() < 0.8 => stick.norm_or(side),
                (false, _) => dir,
                _ => (side + away * 0.35).norm_or(side),
            };
        } else if self.chain_across(dir * T.step.distance).is_some() {
            // Under the arms at a walk, over them at a run.
            kind = if r.vel.len() > T.leap_from { EvadeKind::Leap } else { EvadeKind::Step };
        } else if steering && self.pick(dir, 1.7, 0.7, 0).is_some() {
            kind = EvadeKind::Spin;
        }
        // Keep the escape on the mat: slide along a line instead of over it.
        let line = self.side_line() - 0.4;
        if steering && (r.pos.z + dir.z * 1.8).abs() > line && dir.z * r.pos.z > 0.0 {
            dir = v2(if dir.x.abs() < 0.2 { -1.0 } else { dir.x }, dir.z * 0.15).norm_or(v2(-1.0, 0.0));
        }
        (kind, dir)
    }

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
            Act::Dodge | Act::Leap if r.act_t > r.act_span * 0.75 => 0.6,
            Act::Feint => 0.35,
            Act::Struggle => 1.0,
            Act::Move if !r.set() => 0.4 + 0.3 * (1.0 - r.poise / T.set).max(0.0),
            _ => 0.0,
        }
    }

    /// Balanced, with the wind to move and the raider in his sight: a touch at him finds nobody.
    pub(crate) fn ready_for(&self, i: usize) -> bool {
        let d = &self.p[i];
        d.set() && d.stamina >= T.slip_wind && in_sight(d.yaw, self.r().pos - d.pos)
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
                Act::Windup if d.open_coil && dist < T.coil_dive[1] => (0.3 - d.act_t).max(0.12) + run,
                Act::Windup if !d.open_coil && dist < hold.range + 0.9 => (d.act_span - d.act_t).max(0.0) + run,
                Act::Tackle if d.clasp > 0 => 0.0,
                Act::Tackle if d.live => {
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
            if !d.active() || d.touched || matches!(d.act, Act::Hold | Act::Blown | Act::Down | Act::Rise) || skip >> (i % TEAM) & 1 == 1 {
                continue;
            }
            let gap = d.pos + (d.vel - r.vel * 0.3) * 0.08 - r.pos;
            let dist = gap.len();
            let off = libm::acosf(gap.norm_or(aim).dot(aim).clamp(-1.0, 1.0));
            if dist > range || off > cone {
                continue;
            }
            // A person means the man he steers at, however near the others are.
            let way = if r.human && r.wish.len() > 0.3 { T.mark_steer } else { 0.9 };
            let ripe = if matches!(d.act, Act::Windup | Act::Whiff | Act::Stagger) { 0.3 } else { 0.0 };
            let kept = if self.mark == i as i8 { T.mark_keep } else { 0.0 };
            let score = dist / range + off / cone * way - ripe - kept;
            if score < best_score {
                best_score = score;
                best = Some(i);
            }
        }
        best
    }

    pub(crate) fn immune(&self, kind: TackleKind) -> bool {
        let r = self.r();
        let at_home = !self.crossed && r.pos.x <= HOME_LINE;
        if at_home || r.safe_t > 0.0 || r.act == Act::Awaken || r.act == Act::Burst {
            return true;
        }
        let t = r.act_t / r.act_span.max(0.01);
        match r.act {
            Act::Leap => (0.08..0.88).contains(&t) && matches!(kind, TackleKind::Ankle | TackleKind::Thigh),
            Act::Dodge if r.evade == EvadeKind::Spin => t < 0.85 && !matches!(kind, TackleKind::Ankle),
            _ => false,
        }
    }
}

impl Sim {
    /// Whether a dodge now is clean, and the seconds until a person's man is reached.
    pub fn view_warning(&self) -> Option<(bool, f32)> {
        self.warning().map(|w| (w.clean, w.eta))
    }

    pub(crate) fn raider_act(&mut self, input: &Input, dt: f32) {
        let open = self.raider_can_act();
        {
            let w = &mut self.w;
            let r = w.rm();
            r.act_t += dt;
            r.safe_t = (r.safe_t - dt).max(0.0);
            r.stale_t = (r.stale_t - dt).max(0.0);
            r.landed_t = (r.landed_t - dt).max(0.0);
            if r.landed_t > 0.0 && r.buf_evade > 0 {
                r.buf_evade = T.buffer_ticks;
            }
            r.awake_t = (r.awake_t - dt).max(0.0);
            let tired = matches!(r.act, Act::Struggle | Act::Dodge | Act::Leap);
            if !tired {
                r.stamina = sat(r.stamina + T.stamina_regen * dt);
            }
            let glow = if r.awake_t > 0.0 { 1.0 } else { 0.0 };
            r.aura = toward(r.aura, glow, 5.0 * dt);
        }
        if !open {
            if self.phase == Phase::Intro {
                self.raider_run(&Input::default(), 0.0, dt);
            } else {
                self.settle(dt);
            }
            self.w.mark = NOBODY;
            return;
        }
        self.open_zone();
        if self.config.powers && self.r().buf_awaken > 0 && self.meter[self.raiding as usize] >= 1.0 && !matches!(self.r().act, Act::Pinned | Act::Awaken) {
            self.awaken();
        }
        let wish = self.r().wish;
        self.w.steer = self.steer + (wish - self.steer) * (1.0 - libm::expf(-dt / T.steer_ease));
        self.w.mark = self.marked().map_or(NOBODY, |i| i as i8);
        match self.r().act {
            Act::Move | Act::Ready => {
                if !self.raider_choices() {
                    self.raider_run(input, 1.0, dt);
                }
            }
            Act::Feint => self.feint_step(input, dt),
            Act::Strike => self.strike_step(input, dt),
            Act::Dodge | Act::Leap => self.evade_step(dt),
            act @ (Act::Awaken | Act::Burst) => {
                if act == Act::Burst {
                    self.raider_run(input, 1.0, dt);
                } else {
                    slide_to_rest(self.rm(), 14.0, dt);
                    self.glide(dt);
                }
                if self.r().act_t >= self.r().act_span {
                    self.rm().go(Act::Move);
                }
            }
            Act::Struggle | Act::Pinned => {}
            _ => self.rm().go(Act::Move),
        }
    }

    fn glide(&mut self, dt: f32) {
        let (line, owes) = (self.side_line(), self.owes());
        let r = self.rm();
        let step = r.vel * dt;
        r.pos += step;
        r.keep_in(v2(0.3 - T.court.half_length, f32::NEG_INFINITY), v2(f32::INFINITY, f32::INFINITY));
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
        if owes && r.pos.x < HOME_LINE + WALL {
            r.pos.x = HOME_LINE + WALL;
            r.vel.x = r.vel.x.max(0.0);
        }
        if r.pos.x > T.court.half_length - WALL {
            r.pos.x = T.court.half_length - WALL;
            r.vel.x = r.vel.x.min(0.0);
        }
    }

    fn settle(&mut self, dt: f32) {
        if self.outcome == Outcome::Escape && self.r().act == Act::Move {
            let (left, t) = ((self.rest - self.r().pos).len(), self.r().act_t);
            if left < 0.3 || t > T.run_on_time {
                self.rm().go(Act::Celebrate);
            }
        }
        let home = self.outcome == Outcome::Escape;
        let running = home && matches!(self.r().act, Act::Move | Act::Celebrate);
        if running {
            let (to, mate) = (self.rest, self.greeter().map(|i| self.p[i].pos));
            self.arrive(self.raider as usize, to, mate, &T.raider, dt);
        }
        let r = self.rm();
        if matches!(r.act, Act::Pinned) {
            return;
        }
        if r.act == Act::Rise {
            slide_to_rest(r, 12.0, dt);
            if r.act_t >= r.act_span {
                r.go(if home { Act::Move } else { Act::Dejected });
            }
            return;
        }
        if r.act == Act::Down && r.act_t >= T.spent_time {
            r.start(Act::Rise, T.rise_time, 0.0);
        }
        if r.y > 0.0 {
            r.y = (r.y - 4.0 * dt).max(0.0);
        }
        if !running {
            slide_to_rest(r, 12.0, dt);
        }
        r.pos += r.vel * dt;
        r.pos.x = r.pos.x.max(0.3 - T.court.half_length);
        r.pos.z = r.pos.z.clamp(0.3 - T.court.half_width, T.court.half_width - 0.3);
    }

    /// Runs man `i` up to `to`, easing off in time, and turns him to `mate` as he gets there.
    pub(crate) fn arrive(&mut self, i: usize, to: V2, mate: Option<V2>, gait: &Gait, dt: f32) {
        let (upright, ease) = (1.0 - 0.7 * self.low, self.ease);
        let p = &mut self.p[i];
        let way = to - p.pos;
        let pace = libm::sqrtf(2.0 * ease * (way.len() - 0.05).max(0.0)).min((0.8 * upright * gait.forward).max(p.vel.len()));
        let face = match mate {
            Some(at) if pace < 3.0 || p.vel.len() < 3.0 => (at - p.pos).yaw(),
            _ if pace > 1.0 => way.yaw(),
            _ => p.yaw,
        };
        swing_round(p, face, gait, dt);
        p.vel += (way.norm_or(V2::ZERO) * pace - p.vel).clamp_len(1.2 * ease * dt);
    }

    fn raider_run(&mut self, input: &Input, power: f32, dt: f32) {
        // He feels his way in, and only runs once he has something to run home with.
        let up = 1.0 - sat(self.climb / T.climb[0]);
        let power = power * (1.0 - 0.65 * self.low) * lerp(T.climb[1], 1.0, up * up);
        self.climb = (self.climb - dt).max(0.0);
        let wary = self.tags == 0 && self.r().pos.x > 0.0 && input.stick.x > -0.4;
        let stick = input.stick * if wary { power * T.wary } else { power };
        let face = self.raider_face(stick);
        let (line, owes) = (self.side_line(), self.owes());
        let boost = if self.awake() { T.awake_speed } else { 1.0 };
        let r = self.rm();
        locomote(r, stick, face, &T.raider, boost, dt);
        // Only a long, deliberate push straight at a line steps over it.
        let mut push = 0.0f32;
        if line - r.pos.z.abs() < WALL + 0.06 {
            push = input.stick.z * power * r.pos.z.signum();
        }
        if T.court.half_length - r.pos.x < WALL + 0.06 {
            push = push.max(input.stick.x * power);
        }
        if owes && r.pos.x < HOME_LINE + WALL + 0.06 {
            push = push.max(-input.stick.x * power);
        }
        r.lean = if push > T.lean_push { (r.lean + dt / T.lean_time).min(1.0) } else { toward(r.lean, 0.0, 4.0 * dt) };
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
            let score = dist + wrap(gap.yaw() - yaw).abs() * 0.9 - d.intent * 0.5 - if r.facing_at == i as i8 { 0.7 } else { 0.0 };
            if dist < T.focus_range && score < best {
                best = score;
                focus = Some((i, gap.yaw()));
            }
        }
        let turned = r.turned;
        self.rm().facing_at = focus.map_or(NOBODY, |(i, _)| i as i8);
        let push = stick.len();
        let Some((_, focus)) = focus else {
            return if push > 0.15 { stick.yaw() } else { yaw };
        };
        if push < 0.15 {
            return focus;
        }
        let off = wrap(stick.yaw() - focus);
        let turned = push > if turned { 0.6 } else { 0.72 } && off.abs() > if turned { 1.5 } else { 2.0 };
        self.rm().turned = turned;
        if turned { stick.yaw() } else { wrap(focus + off * lerp(0.62, 0.0, ramp(off.abs(), 1.6, 2.6))) }
    }

    fn raider_choices(&mut self) -> bool {
        if self.r().dodges() {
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
            r.lean = -T.lean_grace;
            let target = usize::try_from(self.mark).ok().or_else(|| self.pick(self.aim(), T.tap_range + 0.5, PI, 0));
            let hit = if self.shows(target) { T.level(self.difficulty()).tell } else { f32::from(T.tap_startup_ticks) * TICK };
            self.rm().start(Act::Strike, hit + T.tap_active + T.tap_recover_miss, hit);
            let limb = self.reaching(target);
            let r = self.rm();
            r.target = target.map_or(NOBODY, |t| t as i8);
            r.limb = limb;
            return true;
        }
        false
    }

    /// A person has to be able to see a robot's touch coming.
    fn shows(&self, target: Option<usize>) -> bool {
        !self.r().human && target.is_some_and(|t| self.p[t].human)
    }

    fn within_reach(&self) -> Option<usize> {
        let steering = self.r().wish.len() > 0.3;
        self.pick(self.aim(), self.tap_range(), if steering { 1.9 } else { PI }, 0)
    }

    fn marked(&self) -> Option<usize> {
        match self.r().act {
            Act::Move | Act::Ready | Act::Feint | Act::Dodge | Act::Leap => self.within_reach(),
            Act::Strike => usize::try_from(self.r().target).ok().filter(|&t| !self.p[t].touched),
            _ => None,
        }
    }

    fn aim(&self) -> V2 {
        let r = self.r();
        if r.wish.len() <= 0.3 {
            r.facing()
        } else if r.human {
            self.steer.norm_or(r.facing())
        } else {
            r.wish.norm_or(r.facing())
        }
    }

    pub(crate) fn limb_for(&self, t: usize) -> Limb {
        let r = self.r();
        let gap = self.p[t].pos - r.pos;
        let toe = gap.len() > T.toe_from && gap.norm_or(r.facing()).dot(r.facing()) > 0.6;
        match (toe, gap.dot(r.facing().right()) > 0.0) {
            (true, true) => Limb::FootR,
            (true, false) => Limb::FootL,
            (false, true) => Limb::HandR,
            (false, false) => Limb::HandL,
        }
    }

    fn reaching(&self, target: Option<usize>) -> Limb {
        match (target, self.r().limb) {
            (Some(t), _) => self.limb_for(t),
            (None, Limb::HandL | Limb::FootL) => Limb::HandR,
            (None, _) => Limb::HandL,
        }
    }

    /// The hand is out but has not gone. Letting go sends it, or takes it back when nobody is there.
    fn feint_step(&mut self, input: &Input, dt: f32) {
        if self.r().dodges() {
            self.rm().charge = 0.0;
            self.start_evade();
            return;
        }
        if !input.attack {
            let (mark, near) = (self.mark, self.mark != NOBODY);
            let shown = self.shows(usize::try_from(mark).ok());
            let tell = T.level(self.difficulty()).tell * T.tell_after_fake;
            let r = self.rm();
            r.charge = 0.0;
            if shown {
                r.launched = false;
                r.hits = 0;
                r.target = mark;
                r.start(Act::Strike, tell + T.tap_active + T.tap_recover_miss, tell);
            } else if near {
                r.start(Act::Strike, T.tap_active + T.tap_recover_miss, 0.03);
                self.launch_tap();
            } else {
                r.go(Act::Move);
            }
            return;
        }
        let before = self.r().charge;
        self.rm().charge = sat(before + dt / T.feint_time);
        if before < T.feint_sell && self.r().charge >= T.feint_sell {
            self.sell();
        }
        self.raider_run(input, T.feint_speed, dt);
    }

    /// Whoever takes the hand for a real touch lunges at it or jumps back, and is late for what comes next.
    fn sell(&mut self) {
        let from = self.r().pos;
        let aim = self.aim();
        let fresh = libm::powf(T.feint_stale, self.feints as f32);
        let odds = T.level(self.difficulty()).bite * fresh;
        self.feints = self.feints.saturating_add(1);
        let mut lunged = false;
        for i in self.defenders() {
            let d = self.p[i];
            let gap = d.pos - from;
            let seen = d.facing().dot(-gap) > 0.0;
            if d.human || !matches!(d.act, Act::Move) || !d.active() || !seen || gap.len() > T.feint_range || gap.norm_or(aim).dot(aim) < 0.5 {
                continue;
            }
            if !self.rng.chance(odds) {
                continue;
            }
            if !lunged && self.rng.chance(0.15 + 0.6 * T.person(d.temper).aggression) {
                lunged = true;
                self.start_windup(i);
                let p = &mut self.p[i];
                p.act_span = T.bite_windup;
                p.bit = true;
                p.dir = -gap;
                p.brain.plan = Plan::Commit;
                p.brain.plan_t = 0.0;
                p.brain.aim = V2::ZERO;
                p.brain.cancel_at = 0.0;
            } else {
                hop(&mut self.p[i], from);
            }
            let (id, pos) = (self.raider as i8, self.p[i].pos);
            self.emit(Event { kind: EventKind::Bite, actor: id, target: i as i8, pos, ..Event::default() });
        }
    }

    fn strike_step(&mut self, input: &Input, dt: f32) {
        let r = *self.r();
        if !r.launched {
            if self.r().dodges() {
                self.start_evade();
                return;
            }
            if let Ok(t) = usize::try_from(r.target).map(|t| self.p[t].pos) {
                let to = (t - r.pos).yaw();
                self.rm().yaw = turn(r.yaw, to, 18.0 * dt);
            }
            // A thumb on the button never plants his feet: he runs on into the touch or the charge, but no closer than his arm is long.
            let mut input = *input;
            if let Ok(t) = usize::try_from(r.target) {
                let gap = self.p[t].pos - r.pos;
                let (way, room) = (gap.norm_or(V2::ZERO), gap.len() - T.hand_reach);
                let least = (room * T.arm_brake).max(0.0);
                let r = self.rm();
                r.vel += way * (least - r.vel.dot(way)).min(0.0);
                if room < 0.1 {
                    input.stick += way * -input.stick.dot(way).max(0.0);
                }
            }
            self.raider_run(&input, T.press_speed, dt);
            let r = self.rm();
            if r.act_t >= r.act_hit {
                if !input.attack {
                    self.launch_tap();
                } else if r.held_ticks >= T.hold_ticks {
                    r.go(Act::Feint);
                    r.charge = T.hold_ticks as f32 * TICK / T.feint_time;
                    self.alarmed = false;
                    self.note(EventKind::Feint);
                } else {
                    r.act_t = r.act_hit;
                }
            }
            return;
        }
        if r.live {
            self.strike_travel(dt);
        } else {
            let r = self.rm();
            let after = r.act_t - r.act_hit;
            // The arm follows through while the legs already answer.
            let runs = after > T.tap_free[1] && input.stick.len() > 0.3;
            if !runs {
                slide_to_rest(r, 20.0, dt);
            }
            let hit = r.hits != 0;
            let done = r.act_t >= r.act_span;
            if done || hit && after > T.tap_free[0] {
                r.charge = 0.0;
                if r.dodges() || r.buf_attack > 0 {
                    r.go(Act::Move);
                    self.raider_choices();
                } else if done {
                    r.go(Act::Move);
                }
            } else if r.dodges() && after > T.tap_free[2] {
                r.charge = 0.0;
                self.start_evade();
            }
            if runs {
                self.raider_run(input, 1.0, dt);
            } else {
                self.glide(dt);
            }
        }
    }

    fn launch_tap(&mut self) {
        let aim = self.aim();
        let range = self.tap_range();
        let reaching = self.r().act == Act::Strike && self.r().act_t > 0.0;
        let meant = usize::try_from(self.r().target).ok().filter(|&t| reaching && self.p[t].active() && (self.p[t].pos - self.r().pos).len() < range);
        let target = meant.or_else(|| self.within_reach());
        let mut dir = aim;
        let mut run = 0.7;
        let limb = if reaching { self.r().limb } else { self.reaching(target) };
        self.rm().limb = limb;
        if let Some(t) = target {
            let gap = self.p[t].pos + self.p[t].vel * 0.07 - self.r().pos;
            let reach = if matches!(limb, Limb::HandL | Limb::HandR) { T.hand_reach } else { T.foot_reach };
            dir = gap.norm_or(aim);
            run = (gap.len() - reach).clamp(0.12, T.tap_lunge * if self.awake() { 1.7 } else { 1.0 });
        }
        let r = self.rm();
        r.target = target.map_or(NOBODY, |t| t as i8);
        r.dir = dir;
        r.power = T.tap_power;
        r.stamina = (r.stamina - T.tap_stamina).max(0.0);
        r.travel = run;
        r.live = true;
        r.launched = true;
        r.vel = dir * r.vel.dot(dir).max(0.0);
        if let Some(t) = target {
            self.maybe_slip(t);
            if self.r().human && self.tags == 0 {
                self.hush();
            }
        }
        self.strike_note();
    }

    /// A set man who sees a touch coming hops out of it. It costs him wind, so pressing the same man breaks him.
    fn maybe_slip(&mut self, t: usize) {
        let level = T.level(self.difficulty());
        let from = self.r().pos;
        let d = self.p[t];
        if !d.human && self.ready_for(t) && self.phantom == 0 && self.rng.chance(level.slip) {
            hop(&mut self.p[t], from);
            let p = &mut self.p[t];
            p.safe_t = p.act_span;
            p.steady = true;
        }
    }

    fn tap_range(&self) -> f32 {
        T.tap_range * if self.awake() { T.awake_range } else { lerp(T.tap_tired, 1.0, ramp(self.r().stamina, 0.0, 0.3)) }
    }

    fn strike_travel(&mut self, dt: f32) {
        if let Ok(t) = usize::try_from(self.r().target) {
            let r = *self.r();
            let to = (self.p[t].pos - r.pos).yaw();
            let rm = self.rm();
            rm.dir = V2::from_yaw(turn(r.dir.yaw(), to, 8.0 * dt));
            rm.vel = rm.dir * r.vel.len();
        }
        let r = self.rm();
        let slowing = libm::sqrtf(9.0 + 2.0 * T.land * r.travel.max(0.0));
        let want = r.dir * slowing.min(T.tap_speed);
        drive(r, want, dt);
        let line = self.side_line();
        let r = self.rm();
        r.yaw = turn(r.yaw, r.dir.yaw(), 22.0 * dt);
        let step = r.vel.len() * dt;
        r.travel -= step;
        r.pos += r.dir * step;
        r.lean = -T.lean_grace;
        let (far, wide) = (T.court.half_length - 0.2, line - 0.15);
        let mut along = r.dir;
        if r.pos.x > far {
            r.pos.x = far;
            along.x = along.x.min(0.0);
        }
        if r.pos.z.abs() > wide {
            r.pos.z = wide * r.pos.z.signum();
            along.z = if along.z * r.pos.z > 0.0 { 0.0 } else { along.z };
        }
        // Meeting a line turns the strike along it, and what pointed at the crowd is lost.
        let kept = along.len();
        if kept < 0.999 {
            r.travel = if kept < 0.2 { 0.0 } else { r.travel * kept };
            r.dir = along.norm_or(r.dir);
            r.vel = r.dir * r.vel.len();
        }
        let at = *self.r();
        let reach = if matches!(at.limb, Limb::HandL | Limb::HandR) { T.hand_reach } else { T.foot_reach };
        for i in self.defenders() {
            let d = self.p[i];
            if !d.active() || d.touched || at.hits != 0 {
                continue;
            }
            let gap = d.pos - at.pos;
            let dist = gap.len();
            let near = dist < reach + 0.08 && gap.norm_or(at.dir).dot(at.dir) > 0.4 && (at.target < 0 || at.target as usize == i || dist < T.brush_reach);
            let slipped = d.act == Act::Dodge && d.safe_t > 0.0 && dist > T.brush_reach;
            // A committed tackle beats a touch.
            let set = d.act == Act::Windup && d.act_span > 0.0 && d.act_t > d.act_span * T.set_late;
            let beaten = d.act == Act::Tackle || set;
            if near && !slipped && !beaten {
                self.rm().hits |= 1 << (i % TEAM);
                self.tag(i, at.power, at.limb);
                break;
            }
        }
        let r = self.rm();
        let hit = r.hits != 0;
        if r.travel <= 0.0 || hit || r.act_t > r.act_hit + T.tap_active {
            r.live = false;
            r.stamina = sat(r.stamina + if hit { T.tap_stamina } else { 0.0 });
            r.act_hit = r.act_t;
            r.act_span = r.act_t + if hit { T.tap_recover_hit } else { T.tap_recover_miss };
            r.vel = r.vel.clamp_len(if hit { 3.0 } else { 4.0 });
            if !hit {
                self.pounce();
            }
        }
    }

    /// A touch that finds nobody leaves him stretched out, and the nearest men know it.
    fn pounce(&mut self) {
        let at = self.r().pos;
        if at.x < 0.6 || self.phantom > 0 || !self.w.rng.chance(T.level(self.w.difficulty()).pounce) {
            return;
        }
        let near = self.defenders().filter(|&i| self.robots_ready(i)).map(|i| ((self.p[i].pos - at).len(), i)).min_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((_, i)) = near.filter(|n| n.0 < 2.9) {
            self.send(i, Plan::Close, 0.0);
        }
    }

    pub(crate) fn tag(&mut self, i: usize, power: f32, limb: Limb) {
        if self.p[i].touched {
            return;
        }
        let r = *self.r();
        let counter = matches!(self.p[i].act, Act::Windup | Act::Tackle);
        let power = sat(power + if counter { 0.25 } else { 0.0 } + if self.awake() { 0.2 } else { 0.0 });
        let dir = (self.p[i].pos - r.pos).norm_or(r.facing());
        self.chain = if self.chain_t > 0.0 { self.chain.saturating_add(1) } else { 1 };
        self.chain_t = T.combo_window;
        if self.tags == 0 {
            self.hang();
        }
        self.touch(i);
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_tag);
        self.hit_stop(if counter { T.stop_counter } else { T.stop_tap });
        let y = match limb {
            Limb::HandL | Limb::HandR => 1.25,
            _ => 0.95,
        };
        let e = Event { kind: EventKind::Tag, actor: r.id as i8, target: i as i8, limb, power, count: self.chain, pos: r.pos.lerp(self.p[i].pos, 0.8), y, dir, ..Event::default() };
        self.emit(e);
        self.rouse(i);
    }

    /// He is on his feet and his hands are on nobody.
    pub(crate) fn hand_free(&self) -> bool {
        let r = self.r();
        self.phase == Phase::Raid && (matches!(r.act, Act::Move | Act::Feint) || r.act == Act::Strike && r.launched && !r.live && r.hits == 0)
    }

    /// He runs at a man without a press, and his nearer hand goes out to him.
    pub(crate) fn brush(&mut self, i: usize) {
        let limb = self.limb_for(i);
        if self.hand_free() && !self.p[i].touched {
            let dir = (self.p[i].pos - self.r().pos).norm_or(self.r().facing());
            let r = self.rm();
            r.limb = limb;
            r.dir = dir;
            r.target = i as i8;
            r.hits = 1 << (i % TEAM);
            r.power = T.tap_power;
            r.live = false;
            r.launched = true;
            r.start(Act::Strike, T.tap_recover_hit, 0.0);
            self.strike_note();
        }
        self.tag(i, 0.15, limb);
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
        let threat = self.threat_to_dodge();
        let (kind, dir) = self.escape(threat);
        let fresh = r.stamina >= T.evade_stamina * 0.9 && r.stale_t == 0.0;
        let shape = evade_shape(kind);
        let phantom = threat.is_some_and(|t| t.eta <= T.level(self.difficulty()).phantom_window) && fresh && self.phantom == 0;
        let r = self.rm();
        r.buf_evade = 0;
        r.lean = -T.lean_grace;
        r.stamina = (r.stamina - T.evade_stamina).max(0.0);
        r.evade = kind;
        r.dir = dir;
        r.charge = 0.0;
        r.live = false;
        r.travel = 0.0;
        r.stale_t = if phantom { 0.0 } else { T.evade_stale };
        r.power = if fresh { 1.0 } else { 0.35 };
        r.target = threat.map_or(NOBODY, |t| t.from as i8);
        r.safe_t = r.safe_t.max(if fresh { shape.safe } else { 0.0 });
        let act = match kind {
            EvadeKind::Leap => Act::Leap,
            _ => Act::Dodge,
        };
        r.start(act, shape.span, 0.0);
        self.note(if kind == EvadeKind::Leap && threat.is_some() { EventKind::LeapOver } else { EventKind::Dodge });
        if phantom {
            self.start_phantom(threat.map_or(0, |t| t.from));
        }
    }

    /// The man who dived at a feint is on the floor and the raider is not there. Once a raid, and only for a person.
    pub(crate) fn break_him(&mut self, i: usize) {
        let r = *self.r();
        if self.broken || !r.human || !self.p[i].bit || self.phase != Phase::Raid || self.phantom > 0 || self.zone > 0 || matches!(r.act, Act::Struggle | Act::Pinned) {
            return;
        }
        self.broken = true;
        self.broke = T.broke_ticks;
        self.hit_stop(T.broke_still);
        self.emit(Event { kind: EventKind::Broke, actor: r.id as i8, target: i as i8, pos: self.p[i].pos, ..Event::default() });
    }

    /// A clean dodge gives the wind back and charges the power.
    fn read(&mut self, i: usize) {
        self.reads = (self.reads + 1).min(T.zone_reads);
        let p = &mut self.p[i];
        p.stamina = sat(p.stamina + T.evade_stamina);
    }

    /// A defender steered by a person let the hand go past him: the raider is wide open.
    pub(crate) fn slip_past(&mut self, i: usize) {
        self.p[i].safe_t = T.phantom_safe;
        self.read(i);
        self.slow_to(T.slip_ticks, T.slip_flow);
        let pos = self.p[i].pos;
        self.emit(Event { kind: EventKind::Phantom, actor: i as i8, target: self.raider as i8, pos, ..Event::default() });
    }

    /// Whether a person asked for the power and has it.
    pub(crate) fn charged(&self, i: usize) -> bool {
        self.phase == Phase::Raid && self.p[i].human && self.p[i].buf_awaken > 0 && self.reads >= T.zone_reads
    }

    fn open_zone(&mut self) {
        let who = self.raider as usize;
        if !self.charged(who) || self.r().act == Act::Pinned {
            return;
        }
        self.reads = 0;
        if self.r().act == Act::Struggle {
            self.throw_off(true);
        }
        self.phantom = 0;
        self.slow = 0;
        self.zone = T.zone_ticks;
        let r = self.rm();
        r.buf_awaken = 0;
        r.awake_t = f32::from(T.zone_ticks) * TICK;
        r.stamina = 1.0;
        self.note(EventKind::Zone);
        if !self.opened {
            self.opened = true;
            self.opening = T.opening_ticks;
            self.broke = 0;
        }
    }

    fn start_phantom(&mut self, from: usize) {
        let side = self.raiding as usize;
        self.meter[side] = sat(self.meter[side] + T.meter_phantom);
        self.phantom = if self.tags > 0 { T.phantom_ticks } else { T.phantom_early };
        self.slow = 0;
        self.broke = 0;
        self.hit_stop(T.stop_phantom);
        let r = self.rm();
        r.safe_t = r.safe_t.max(T.phantom_safe);
        let pos = r.pos;
        let id = r.id as i8;
        self.emit(Event { kind: EventKind::Phantom, actor: id, target: from as i8, pos, ..Event::default() });
        if self.r().human {
            self.read(id as usize);
        }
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
        let want = r.dir * (shape.distance / shape.span * glide * r.power);
        drive(r, want, dt);
        r.y = 4.0 * shape.height * t * (1.0 - t);
        let leaps = r.act == Act::Leap;
        if leaps && t > T.leap_heed {
            // His feet come down first, and a press made on the way is kept for the landing.
            for press in [&mut r.buf_attack, &mut r.buf_evade] {
                *press = if *press > 0 { T.buffer_ticks } else { 0 };
            }
        }
        let act_out = !leaps && (r.buf_attack > 0 && t > 0.62 || r.buf_evade > 0 && t > 0.88);
        if t >= 1.0 || act_out {
            r.landed_t = if leaps { T.leap_land } else { 0.0 };
            r.y = 0.0;
            r.vel = r.vel.clamp_len(T.raider.side);
            r.go(Act::Move);
            if act_out || leaps {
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
        self.slow_pace = 0.45;
        self.note(EventKind::Awaken);
        let at = self.r().pos;
        for i in self.defenders() {
            let p = &mut self.p[i];
            p.brain.nerve *= 0.3;
            let away = p.pos - at;
            if p.active() && away.len() < T.awake_blast && matches!(p.act, Act::Move | Act::Windup | Act::Tackle | Act::Whiff | Act::Dodge) {
                p.vel = away.norm_or(v2(1.0, 0.0)) * 5.0;
                p.live = false;
                p.clasp = 0;
                p.start(Act::Stagger, T.stagger_time, 0.0);
            }
        }
    }
}

fn evade_shape(k: EvadeKind) -> &'static Evade {
    let t = shared();
    [&t.step, &t.spin, &t.leap][k as usize]
}
