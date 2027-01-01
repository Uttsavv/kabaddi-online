use crate::kinds::*;
use crate::math::*;
use crate::step::{drive, locomote, slide_to_rest};
use crate::tune::{Gait, T};
use crate::world::*;

impl World {
    /// The hold a defender takes from where he stands: angle, distance and habit.
    pub(crate) fn choose_tackle(&self, i: usize) -> TackleKind {
        let d = &self.p[i];
        let r = self.r();
        let person = T.person(d.temper);
        let gap = r.pos - d.pos;
        let dist = gap.len();
        let front = (-gap).norm_or(r.facing()).dot(r.facing());
        let coming = r.vel.dot(-gap) > 1.5 * dist;
        let habit = ((self.tick / 7 + i as u32 * 5) % 20) as f32 / 20.0 < person.favour;
        if dist > 2.05 * self.stand_range() {
            return TackleKind::Dash;
        }
        if self.low > 0.5 {
            return TackleKind::Ankle;
        }
        // Between him and the middle of the mat near a line, the shove is worth more than the grip.
        let out = r.pos.z.signum();
        if self.room() < T.trap_room - 0.2 && gap.z * out > 0.3 && dist < 1.7 && r.act != Act::Struggle {
            return TackleKind::Block;
        }
        if habit && let Some(k) = person.favourite {
            return k;
        }
        if r.act == Act::Struggle {
            return if front > 0.0 { TackleKind::Thigh } else { TackleKind::Waist };
        }
        match front {
            f if f > 0.5 && coming => TackleKind::Block,
            f if f > 0.5 => TackleKind::Thigh,
            f if f > -0.3 => {
                if dist > 1.5 {
                    TackleKind::Ankle
                } else {
                    TackleKind::Thigh
                }
            }
            _ => {
                if dist > 1.6 {
                    TackleKind::Ankle
                } else {
                    TackleKind::Waist
                }
            }
        }
    }

    pub(crate) fn stand_range(&self) -> f32 {
        if self.fired_up() { T.stand_range } else { 1.0 }
    }
}

impl Sim {
    pub(crate) fn defender_act(&mut self, i: usize, input: &Input, dt: f32) {
        let raid = self.phase == Phase::Raid;
        let (rpos, was) = (self.r().pos, self.p[i].pos);
        let stand = self.fired_up() && self.p[i].active();
        let line = self.side_line();
        let untested = raid && self.tags == 0 && !self.baulk && self.r().vel.x > -1.5;
        let turn = self.squad.turn_t == 0.0 || self.r().act == Act::Struggle;
        let side = self.p[i].side as usize;
        if raid && self.config.powers && self.p[i].buf_awaken > 0 && self.meter[side] >= 1.0 && matches!(self.p[i].act, Act::Move | Act::Windup) {
            self.rally(i);
            return;
        }
        if self.charged(i) && matches!(self.p[i].act, Act::Move | Act::Windup) {
            self.reads = 0;
            self.rally(i);
            return;
        }
        let p = &mut self.p[i];
        if p.act == Act::Bench {
            return;
        }
        p.act_t += dt;
        p.awake_t = (p.awake_t - dt).max(0.0);
        p.safe_t = (p.safe_t - dt).max(0.0);
        p.stamina = sat(p.stamina + T.stamina_regen * 0.8 * dt);
        p.aura = toward(p.aura, if stand { 1.0 } else { 0.0 }, 2.5 * dt);
        match p.act {
            Act::Move | Act::Ready => {
                if raid && p.buf_attack > 0 && (p.human || turn) {
                    self.start_windup(i);
                    return;
                }
                if raid && p.buf_evade > 0 {
                    let clean = p.human && self.warning().is_some_and(|w| w.clean);
                    hop(&mut self.p[i], rpos);
                    if clean {
                        self.slip_past(i);
                    }
                    return;
                }
                if !p.human {
                    p.intent = p.intent.clamp(0.0, 1.0);
                } else {
                    p.intent = toward(p.intent, sat(1.0 - (rpos - p.pos).len() / 3.0) * 0.5, 2.0 * dt);
                }
                let mut stick = input.stick;
                if line - p.pos.z.abs() < T.edge && stick.z * p.pos.z > 0.0 {
                    stick.z *= 0.2;
                }
                if stick.x < 0.0 {
                    // Nobody meets him on his own doorstep: until he has touched someone they let him come in.
                    stick.x *= if untested {
                        ramp(p.pos.x, T.hold_back - 1.2, T.hold_back).max(0.1)
                    } else if p.pos.x < T.edge {
                        0.1
                    } else {
                        1.0
                    };
                } else if p.pos.x > T.court.half_length - T.edge {
                    stick.x *= 0.1;
                }
                locomote(p, stick, (rpos - p.pos).yaw(), gait(p.human), if stand { T.stand_speed } else { 1.0 }, dt);
                p.pos += p.vel * dt;
                if raid && p.human {
                    let over = if p.pos.z.abs() > line - 0.12 { input.stick.z * p.pos.z.signum() } else { 0.0 };
                    let behind = if p.pos.x > T.court.half_length - 0.07 { input.stick.x } else { 0.0 };
                    p.lean = if over.max(behind) > T.lean_push { p.lean + dt / T.lean_time } else { toward(p.lean, 0.0, 4.0 * dt) };
                    if p.lean >= 1.0 {
                        self.stray(i);
                        return;
                    }
                }
            }
            Act::Windup => {
                if p.buf_evade > 0 {
                    hop(p, rpos);
                    p.intent = 0.3;
                    return;
                }
                p.intent = toward(p.intent, 1.0, 4.0 * dt);
                if p.open_coil {
                    self.coil(i, input, dt);
                    return;
                }
                // A man who took the bait goes for where the hand was.
                let aim = if p.bit {
                    p.dir
                } else if input.stick.len() > 0.3 && (p.human || p.brain.plan == Plan::Commit) {
                    input.stick
                } else {
                    rpos - p.pos
                };
                locomote(p, aim.norm_or(V2::ZERO) * 0.3, aim.yaw(), gait(p.human), 1.0, dt);
                p.pos += p.vel * dt;
                if p.act_t >= p.act_span {
                    let p = *p;
                    if p.human || p.bit || matches!(self.r().act, Act::Dodge | Act::Leap) || self.nearest(&p, aim) < T.dives_within[p.chases as usize] {
                        self.commit(i, aim);
                    } else {
                        self.p[i].go(Act::Move);
                    }
                }
            }
            Act::Tackle => self.tackle_step(i, dt),
            Act::Whiff | Act::Stagger => {
                slide_to_rest(p, if p.act == Act::Whiff { T.dive_slide } else { 13.0 }, dt);
                p.pos += p.vel * dt;
                p.intent = toward(p.intent, 0.0, 3.0 * dt);
                let flat = p.act == Act::Whiff && p.dives();
                let lands = flat && p.act_t >= T.dive_lands && p.act_t - dt < T.dive_lands;
                let pos = p.pos;
                if p.act_t >= p.act_span {
                    let chases = p.chases && raid && (rpos - pos).len() < T.chase_from;
                    p.bit = false;
                    if chases {
                        p.tackle = TackleKind::Ankle;
                        p.start(Act::Windup, T.chase_windup, 0.0);
                    } else {
                        p.go(Act::Move);
                    }
                }
                if lands {
                    self.emit(Event { kind: EventKind::Land, actor: i as i8, target: NOBODY, power: 0.3, pos, ..Event::default() });
                }
            }
            Act::Dodge => {
                let t = sat(p.act_t / p.act_span);
                let want = p.dir * (T.step.distance * 0.75 / p.act_span * (1.6 - 1.2 * t));
                drive(p, want, dt);
                p.pos += p.vel * dt;
                if t >= 1.0 {
                    p.go(Act::Move);
                }
            }
            Act::Blown | Act::Down | Act::Rise => self.fallen(i, dt),
            Act::Celebrate | Act::Dejected | Act::Awaken => {
                slide_to_rest(p, 14.0, dt);
                p.pos += p.vel * dt;
                if p.act == Act::Awaken && p.act_t >= p.act_span {
                    p.go(Act::Move);
                }
            }
            _ => {}
        }
        let playing = self.phase != Phase::Result;
        let p = &mut self.p[i];
        if playing && p.active() && p.act != Act::Hold {
            // A holder dragged over a line walks back; he is not snapped home.
            let room = if p.human { 0.1 } else { T.footing };
            let wide = (line - room).max(was.z.abs() - T.back_over * dt);
            p.keep_in(v2((was.x + T.back_over * dt).min(0.22), -wide), v2(T.court.half_length - 0.05, wide));
        }
    }

    pub(crate) fn start_windup(&mut self, i: usize) {
        let kind = self.choose_tackle(i);
        let level = T.level(self.difficulty());
        let stand = if self.fired_up() { T.stand_windup } else { 1.0 };
        let r = self.raider as i8;
        // Nobody warns a man who is already held.
        let rush = if self.r().act == Act::Struggle { T.pile_windup } else { 1.0 };
        let p = &mut self.p[i];
        if p.human && rush == 1.0 {
            p.stamina = (p.stamina - T.grab_stamina).max(0.0);
        }
        p.buf_attack = 0;
        p.buf_evade = 0;
        p.charge = 0.0;
        p.bit = false;
        p.open_coil = p.human;
        p.tackle = kind;
        p.target = r;
        p.intent = p.intent.max(0.8);
        let span = if p.open_coil { 0.0 } else { level.windup * T.hold(kind).windup * stand * rush };
        p.start(Act::Windup, span, 0.0);
        let robot = !p.human;
        let e = Event { kind: EventKind::Telegraph, actor: i as i8, target: r, tackle: kind, pos: p.pos, ..Event::default() };
        if robot {
            // Once he has touched somebody a second man may come before the first is done.
            self.squad.turn_t = if self.tags > 0 { level.second } else { span + level.beat };
        }
        self.emit(e);
    }

    /// A person's tackle: a tap is a quick grab, holding coils for a longer dive, and letting go goes.
    fn coil(&mut self, i: usize, input: &Input, dt: f32) {
        let r = *self.r();
        let p = &mut self.p[i];
        p.charge = sat((p.act_t - T.coil_from) / T.coil_time);
        let gap = r.pos - p.pos;
        locomote(p, input.stick * T.coil_speed, gap.yaw(), gait(p.human), 1.0, dt);
        p.pos += p.vel * dt;
        if p.act_t < T.quick_windup || input.attack && p.act_t < T.coil_limit {
            return;
        }
        let charge = p.charge;
        let me = *p;
        let kind = self.choose_tackle(i);
        let dive = charge > 0.0;
        let far = lerp(T.coil_dive[0], T.coil_dive[1], charge) * self.stand_range();
        let speed = T.hold(if dive { TackleKind::Dash } else { kind }).speed;
        let to = r.pos + r.vel * ((gap.len() / speed).min(0.35) * 0.8) - me.pos;
        let straight = to.norm_or(me.facing());
        let steer = me.wish.norm_or(straight);
        // A man he can get to is the man he goes for, wherever his feet were taking him.
        let aim = if gap.len() < far + T.hold(kind).reach || me.wish.len() < 0.3 || steer.dot(straight) > libm::cosf(T.dive_cone) { straight } else { steer };
        let p = &mut self.p[i];
        p.tackle = match kind {
            _ if dive && gap.len() > 1.9 => TackleKind::Dash,
            TackleKind::Dash => TackleKind::Ankle,
            kind => kind,
        };
        self.commit(i, aim);
        let p = &mut self.p[i];
        if dive {
            p.act_span = p.act_span.max(far / p.travel + 0.08);
        }
    }

    /// The defending side's full meter: everyone lifts, and the raider's breath goes faster.
    fn rally(&mut self, i: usize) {
        let side = self.p[i].side as usize;
        self.meter[side] = 0.0;
        self.rally_t = T.rally_time;
        self.slow = T.stand_ticks;
        self.slow_flow = T.stand_flow;
        self.slow_pace = T.lead_pace;
        for j in self.defenders() {
            self.p[j].brain.nerve = 1.0;
            self.p[j].stamina = 1.0;
        }
        self.squad.heat += 0.6;
        let p = &mut self.p[i];
        p.buf_awaken = 0;
        p.awake_t = T.rally_time;
        p.open_coil = false;
        p.start(Act::Awaken, 0.4, 0.2);
        let e = Event { kind: EventKind::Awaken, actor: i as i8, target: NOBODY, pos: p.pos, ..Event::default() };
        self.emit(e);
    }

    /// How near a dive along `aim` brings him to a raider who keeps going as he goes now.
    fn nearest(&self, p: &Player, aim: V2) -> f32 {
        let hold = T.hold(p.tackle);
        let gap = self.r().pos - p.pos;
        let drift = self.r().vel - aim.norm_or(p.facing()) * (hold.speed * self.stand_range());
        let t = (-gap.dot(drift) / drift.dot(drift).max(0.01)).clamp(0.0, hold.active + 0.08);
        (gap + drift * t).len()
    }

    pub(crate) fn commit(&mut self, i: usize, aim: V2) {
        let reach = self.stand_range();
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        p.dir = aim.norm_or(p.facing());
        p.yaw = p.dir.yaw();
        let spent = if p.human && p.stamina <= 0.0 { T.spent } else { 1.0 };
        p.travel = hold.speed * reach * spent;
        p.vel = p.dir * p.vel.dot(p.dir).max(0.0);
        p.intent = 1.0;
        p.live = true;
        p.clasp = 0;
        p.start(Act::Tackle, hold.active + 0.08, 0.0);
    }

    fn tackle_step(&mut self, i: usize, dt: f32) {
        let ri = self.raider as usize;
        let immune = self.immune(self.p[i].tackle);
        let room = self.p[i].heaped || self.holders() < T.max_holders as usize;
        let near_miss = matches!(self.r().act, Act::Dodge | Act::Leap);
        let raid = self.phase == Phase::Raid;
        let r = self.p[ri];
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        if p.clasp > 0 {
            // Hands are on him but the grip has not closed: a late thumb still slips it.
            p.act_t -= dt;
            p.clasp -= 1;
            let slipped = immune || !raid || r.act == Act::Pinned || !room;
            if !slipped {
                p.pos += r.vel * dt;
                if p.clasp == 0 {
                    self.grab(i);
                }
                return;
            }
            p.clasp = 0;
            p.live = false;
            if r.act == Act::Struggle {
                p.vel = p.vel.clamp_len(T.pile_drop);
                self.miss(i);
            }
            self.near_miss(near_miss);
            return;
        }
        if (p.human || r.act == Act::Struggle) && p.live {
            p.dir = V2::from_yaw(turn(p.dir.yaw(), (r.pos - p.pos).yaw(), T.dive_steer * dt));
            p.vel = p.dir * p.vel.len();
        }
        let want = p.dir * p.travel;
        drive(p, want, dt);
        p.pos += p.vel * dt;
        let gap = r.pos - p.pos;
        let dist = gap.len();
        let ahead = gap.norm_or(p.dir).dot(p.dir) > T.grab_min_facing || dist < 0.5;
        if p.live && p.act_t <= p.act_span - 0.05 && dist < hold.reach && ahead && raid {
            if immune {
                p.live = false;
                self.near_miss(near_miss);
            } else if room && r.act == Act::Struggle {
                self.grab(i);
                return;
            } else if room && r.act != Act::Pinned {
                p.clasp = T.clasp_ticks;
                return;
            }
        }
        if self.p[i].act_t >= self.p[i].act_span {
            self.miss(i);
            self.break_him(i);
        }
    }

    /// The dive is over and he has nobody.
    pub(crate) fn miss(&mut self, i: usize) {
        let ri = self.raider;
        let p = &mut self.p[i];
        let longer = match p {
            Player { bit: true, .. } => T.bite_whiff,
            Player { human: true, .. } => T.own_whiff,
            _ => 1.0,
        };
        p.live = false;
        p.clasp = 0;
        p.start(Act::Whiff, T.hold(p.tackle).whiff * longer, 0.0);
        let e = Event { kind: EventKind::TackleMiss, actor: i as i8, target: ri as i8, tackle: p.tackle, pos: p.pos, ..Event::default() };
        self.emit(e);
    }

    fn near_miss(&mut self, dodged: bool) {
        if dodged && self.phantom == 0 {
            let side = self.raiding as usize;
            self.meter[side] = sat(self.meter[side] + T.meter_near);
        }
    }

    fn fallen(&mut self, i: usize, dt: f32) {
        let mut landed = None;
        let proud = self.phase == Phase::Result && !matches!(self.outcome, Outcome::Escape | Outcome::Empty);
        let p = &mut self.p[i];
        match p.act {
            Act::Blown => {
                p.vy -= 9.81 * dt;
                p.y += p.vy * dt;
                slide_to_rest(p, 1.5, dt);
                if p.y <= 0.0 {
                    p.y = 0.0;
                    landed = Some(sat(p.power + 0.1));
                    p.vel = p.vel * 0.5;
                    p.start(Act::Down, T.down_time + 0.4 * p.power, 0.0);
                }
            }
            Act::Down => {
                slide_to_rest(p, 9.0, dt);
                if p.act_t >= p.act_span {
                    p.start(Act::Rise, T.rise_time, 0.0);
                }
            }
            Act::Rise => {
                slide_to_rest(p, 12.0, dt);
                if p.act_t >= p.act_span {
                    p.go(if proud { Act::Celebrate } else { Act::Move });
                }
            }
            _ => {}
        }
        p.pos += p.vel * dt;
        p.pos.x = p.pos.x.clamp(-T.court.half_length - 2.0, T.court.half_length + 2.0);
        p.pos.z = p.pos.z.clamp(-T.court.half_width - 2.0, T.court.half_width + 2.0);
        let pos = p.pos;
        if let Some(force) = landed {
            self.emit(Event { kind: EventKind::Land, actor: i as i8, target: NOBODY, power: force, pos, ..Event::default() });
        }
    }
}

pub(crate) fn hop_way(p: &Player, from: V2) -> V2 {
    let away = (p.pos - from).norm_or(v2(1.0, 0.0));
    if p.wish.len() > 0.3 { p.wish.norm_or(away) } else { away }
}

pub(crate) fn hop(p: &mut Player, from: V2) {
    let fresh = p.stamina > T.slip_fresh;
    p.buf_evade = 0;
    p.steady = false;
    p.stamina = (p.stamina - 0.4).max(0.0);
    p.dir = hop_way(p, from);
    p.safe_t = if !fresh {
        0.0
    } else if p.human {
        T.slip_safe
    } else {
        0.16
    };
    p.evade = EvadeKind::Step;
    p.live = false;
    p.charge = 0.0;
    p.start(Act::Dodge, 0.3, 0.0);
}

fn gait(led: bool) -> &'static Gait {
    if led { &T.led } else { &T.defender }
}
