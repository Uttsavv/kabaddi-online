use crate::kinds::*;
use crate::math::*;
use crate::raider::hop_back;
use crate::step::{locomote, slide_to_rest};
use crate::tune::T;
use crate::world::*;

impl World {
    /// The hold a man takes from where he stands and what his place is for.
    pub(crate) fn choose_tackle(&self, i: usize) -> TackleKind {
        let d = &self.p[i];
        let r = self.r();
        let gap = r.pos - d.pos;
        let dist = gap.len();
        if r.act == Act::Struggle {
            return if d.role.corner() { TackleKind::Ankle } else { TackleKind::Waist };
        }
        let outward = gap.z * r.pos.z.signum() > 0.2 * dist;
        let chasing = r.running && gap.x < 0.0;
        if T.court.half_width - r.pos.z.abs() < T.shove_room && outward && !d.role.corner() || chasing && dist > 1.7 && !d.role.corner() {
            return TackleKind::Dash;
        }
        match d.role {
            Role::CornerL | Role::CornerR => TackleKind::Ankle,
            Role::InL | Role::InR if self.p[i].link >= 0 && self.squad.play == Play::Squeeze => TackleKind::Block,
            Role::InL | Role::InR => TackleKind::Waist,
            Role::CoverL | Role::CoverR => TackleKind::Thigh,
            Role::Centre => TackleKind::Waist,
        }
    }

    pub(crate) fn free_to_go(&self, i: usize) -> bool {
        let p = &self.p[i];
        p.active() && !p.human && p.act == Act::Move && p.brain.job != Job::Go
    }
}

impl Sim {
    pub(crate) fn telegraph(&mut self, i: usize) {
        let p = &self.p[i];
        let e = Event { kind: EventKind::Telegraph, actor: i as i8, target: self.raider as i8, tackle: p.tackle, pos: p.pos, ..Event::default() };
        self.emit(e);
    }

    pub(crate) fn defender_act(&mut self, i: usize, input: &Input, dt: f32) {
        let raid = self.phase == Phase::Raid;
        let rpos = self.r().pos;
        let line = self.side_line();
        let p = &mut self.p[i];
        if p.act == Act::Bench {
            return;
        }
        p.act_t += dt;
        p.safe_t = (p.safe_t - dt).max(0.0);
        p.stamina = sat(p.stamina + T.stamina_regen * dt);
        match p.act {
            Act::Move => {
                if raid && p.buf_touch > 0 && p.human {
                    let kind = self.choose_tackle(i);
                    self.wind_up(i, kind, T.human_windup, false);
                    return;
                }
                if raid && p.buf_dodge > 0 && p.human {
                    if p.wish.len() < 0.3 {
                        let kind = self.choose_tackle(i);
                        self.wind_up(i, kind, T.sham + 0.1, true);
                    } else {
                        hop_back(p, rpos);
                    }
                    return;
                }
                let mut stick = input.stick;
                if line - p.pos.z.abs() < 0.4 && stick.z * p.pos.z > 0.0 {
                    stick.z *= 0.2;
                }
                if p.pos.x < 0.5 && stick.x < 0.0 || p.pos.x > T.court.half_length - 0.4 && stick.x > 0.0 {
                    stick.x *= 0.1;
                }
                let cap = if p.human { 9.0 } else { p.brain.haste };
                locomote(p, stick, (rpos - p.pos).yaw(), &T.defend, cap, dt);
                p.pos += p.vel * dt;
                if p.human {
                    p.intent = 0.0;
                }
            }
            Act::Windup => {
                p.intent = toward(p.intent, 1.0, 5.0 * dt);
                if p.sham && p.act_t > T.sham || p.human && p.buf_dodge > 0 {
                    hop_back(p, rpos);
                    return;
                }
                let gap = rpos - p.pos;
                let creep = if gap.len() > T.hold(p.tackle).range * 0.8 { 1.7 } else { 0.3 };
                locomote(p, gap.norm_or(V2::ZERO), gap.yaw(), &T.defend, creep, dt);
                p.pos += p.vel * dt;
                if p.act_t >= p.act_span && !p.sham {
                    self.launch(i);
                }
            }
            Act::Tackle => self.tackle_step(i, dt),
            Act::Whiff | Act::Stagger => {
                slide_to_rest(p, if p.act == Act::Stagger { 7.0 } else { 11.0 }, dt);
                p.pos += p.vel * dt;
                p.intent = toward(p.intent, 0.0, 3.0 * dt);
                if p.act_t >= p.act_span {
                    if p.sprawl {
                        p.sprawl = false;
                        p.start(Act::Down, T.sprawl_time, 0.0);
                        let (pos, id) = (p.pos, p.id as i8);
                        self.emit(Event { kind: EventKind::Land, actor: id, target: NOBODY, power: 0.4, pos, ..Event::default() });
                    } else {
                        p.go(Act::Move);
                    }
                }
            }
            Act::Down => {
                slide_to_rest(p, 9.0, dt);
                p.pos += p.vel * dt;
                if p.act_t >= p.act_span {
                    p.start(Act::Rise, T.rise_time, 0.0);
                }
            }
            Act::Rise => {
                if p.act_t >= p.act_span {
                    p.go(Act::Move);
                }
            }
            Act::Dodge => {
                let t = sat(p.act_t / p.act_span);
                p.vel = p.dir * (4.6 * (1.4 - t));
                p.pos += p.vel * dt;
                if t >= 1.0 {
                    p.go(Act::Move);
                }
            }
            Act::Touched => self.walk_off(i, dt),
            Act::Celebrate | Act::Dejected | Act::Pinned => {
                slide_to_rest(p, 8.0, dt);
                p.pos += p.vel * dt;
            }
            _ => {}
        }
        let p = &mut self.p[i];
        if p.active() && p.act != Act::Hold {
            p.pos.x = p.pos.x.clamp(0.25, T.court.half_length - 0.12);
            p.pos.z = p.pos.z.clamp(0.12 - line, line - 0.12);
        }
    }

    /// Hand raised where he was touched, then off over the nearer side line, out of everybody's way.
    fn walk_off(&mut self, i: usize, dt: f32) {
        let p = &mut self.p[i];
        let to = v2(p.pos.x.clamp(1.5, 6.5), (T.court.half_width + 0.9) * if p.pos.z < 0.0 { -1.0 } else { 1.0 }) - p.pos;
        if p.act_t < 0.7 || to.len() < 0.15 {
            slide_to_rest(p, 6.0, dt);
        } else {
            locomote(p, to.norm_or(V2::ZERO), to.yaw(), &T.defend, 1.7, dt);
        }
        p.pos += p.vel * dt;
    }

    pub(crate) fn wind_up(&mut self, i: usize, kind: TackleKind, span: f32, sham: bool) {
        let raider = self.raider as i8;
        let p = &mut self.p[i];
        p.buf_touch = 0;
        p.buf_dodge = 0;
        p.tackle = kind;
        p.target = raider;
        p.sham = sham;
        p.sprawl = false;
        p.intent = p.intent.max(0.6);
        p.start(Act::Windup, span, 0.0);
        self.telegraph(i);
    }

    fn launch(&mut self, i: usize) {
        let level = T.level(self.config.difficulty);
        let me = self.p[i];
        let hold = T.hold(me.tackle);
        let g = if me.human { *self.glimpse(0) } else { *self.glimpse(level.reaction_ticks / 3) };
        let to = g.pos - me.pos;
        // Too far gone: he lets him go instead of diving at air.
        if !me.human && to.len() > hold.range + 0.95 {
            let p = &mut self.p[i];
            p.brain.job = Job::Shape;
            p.go(Act::Move);
            return;
        }
        let lead = if me.human { 0.8 } else { level.lead };
        let flight = (to.len() - hold.reach).max(0.0) / hold.speed;
        let aim = (to + g.vel * (flight * lead)).yaw() + if me.human { 0.0 } else { me.brain.aim };
        let p = &mut self.p[i];
        p.dir = V2::from_yaw(aim);
        p.yaw = aim;
        p.vel = p.dir * hold.speed;
        p.intent = 1.0;
        p.live = true;
        p.clasp = 0;
        p.start(Act::Tackle, hold.active + 0.06, 0.0);
    }

    fn tackle_step(&mut self, i: usize, dt: f32) {
        let immune = self.immune(self.p[i].tackle);
        let room = self.holders() < T.max_holders as usize;
        let raid = self.phase == Phase::Raid;
        let r = *self.r();
        let p = &mut self.p[i];
        let hold = T.hold(p.tackle);
        let open = !immune && raid && room && r.act != Act::Pinned;
        if p.clasp > 0 {
            // Hands are on him but the grip has not closed: a late thumb still slips it.
            p.act_t -= dt;
            p.clasp -= 1;
            if open {
                p.pos += r.vel * dt;
                if p.clasp == 0 {
                    self.grab(i);
                }
            } else {
                p.clasp = 0;
                p.live = false;
            }
            return;
        }
        if p.human && p.live {
            p.dir = V2::from_yaw(turn(p.dir.yaw(), (r.pos - p.pos).yaw(), T.human_steer * dt));
            p.vel = p.dir * p.vel.len();
        }
        p.pos += p.vel * dt;
        let gap = r.pos - p.pos;
        let ahead = gap.norm_or(p.dir).dot(p.dir) > 0.1 || gap.len() < 0.5;
        if p.live && gap.len() < hold.reach && ahead && raid {
            if open && r.act == Act::Struggle {
                self.grab(i);
                return;
            } else if open {
                p.clasp = T.clasp_ticks;
                return;
            }
            p.live = false;
        }
        if p.act_t >= p.act_span {
            p.live = false;
            p.vel = p.vel * 0.5;
            p.start(Act::Whiff, if p.sprawl { 0.25 } else { hold.whiff }, 0.0);
            let (tackle, pos) = (p.tackle, p.pos);
            let e = Event { kind: EventKind::TackleMiss, actor: i as i8, target: self.raider as i8, tackle, pos, ..Event::default() };
            self.emit(e);
        }
    }
}
