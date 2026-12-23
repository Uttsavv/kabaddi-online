use crate::kinds::*;
use crate::math::*;
use crate::tune::{Gait, T, TICK};
use crate::world::*;

pub(crate) fn locomote(p: &mut Player, stick: V2, face: f32, gait: &Gait, cap: f32, dt: f32) {
    let stick = stick.clamp_len(1.0);
    p.yaw = turn(p.yaw, face, gait.turn * dt);
    let way = stick.norm_or(V2::ZERO);
    let c = way.dot(p.facing());
    let top = if c >= 0.0 { lerp(gait.side, gait.forward, c * c) } else { lerp(gait.side, gait.back, c * c) };
    let goal = stick * top.min(cap);
    let dv = goal - p.vel;
    let accel = if goal.len() < 0.05 || dv.dot(p.vel) < 0.0 { gait.brake } else { gait.accel };
    // A person's stick is answered at once, the raider stops dead, and the last of anybody's stop is not eased, or he would creep.
    let ease = if p.human || goal.len() < 0.05 && (p.raider || p.vel.len() < 0.15) { 1.0 } else { (gait.ease * dt).min(1.0) };
    p.vel += (dv * ease).clamp_len(accel * dt);
}

pub(crate) fn slide_to_rest(p: &mut Player, friction: f32, dt: f32) {
    let l = p.vel.len();
    p.vel = p.vel.norm_or(V2::ZERO) * (l - friction * dt).max(0.0);
}

impl Sim {
    /// Advances one 60 Hz tick. `None` leaves that player to the robots.
    pub fn step(&mut self, people: &[Option<Input>; PLAYERS]) {
        self.event_count = 0;
        if self.phase == Phase::Over {
            return;
        }
        self.tick += 1;
        self.run_clock();
        let dt = TICK * self.flow;
        let lead_dt = TICK * self.pace;
        self.time += dt;
        self.phase_t += dt;
        self.remember();
        let frozen = self.stop > 0;
        self.squad_think(dt);
        let mirror = if self.mirrored() { -1.0 } else { 1.0 };
        for (i, person) in people.iter().enumerate() {
            self.p[i].human = person.is_some();
            let input = match person {
                Some(h) => {
                    let clean = |v: V2| if v.x.is_finite() && v.z.is_finite() { (v * mirror).clamp_len(1.0) } else { V2::ZERO };
                    Input { stick: clean(h.stick), ..*h }
                }
                None if self.p[i].raider => self.pilot_think(lead_dt),
                None if self.p[i].side != self.raiding => self.defender_think(i, dt),
                None => Input::default(),
            };
            if input.awaken && !self.p[i].was_awaken {
                self.awaken(i);
            }
            self.p[i].was_awaken = input.awaken;
            latch(&mut self.p[i], &input, frozen);
            if self.p[i].raider {
                self.raider_act(&input, lead_dt);
            } else if self.p[i].side != self.raiding {
                self.defender_act(i, &input, dt);
            } else {
                self.teammate_act(i, dt);
            }
        }
        self.awake_step(lead_dt);
        self.pile_step(dt);
        self.bodies();
        self.hold_hands();
        self.rules_step(lead_dt);
        self.sense_step(dt);
    }

    fn run_clock(&mut self) {
        let w = &mut self.w;
        if w.stop > 0 {
            w.stop -= 1;
            w.flow = T.stop_flow;
            w.pace = T.stop_flow;
            return;
        }
        let (flow, pace) = if w.slow > 0 {
            w.slow -= 1;
            (w.slow_flow, w.slow_pace)
        } else {
            (1.0, 1.0)
        };
        let settle = |x: f32, to: f32| if x <= T.stop_flow || to < x { to } else { toward(x, to, 0.09) };
        w.flow = settle(w.flow, flow);
        w.pace = settle(w.pace, pace);
    }

    pub(crate) fn hit_stop(&mut self, ticks: u8) {
        self.stop = self.stop.max(ticks);
    }

    fn remember(&mut self) {
        let w = &mut self.w;
        w.seen_acc += w.flow;
        if w.seen_acc < 1.0 {
            return;
        }
        w.seen_acc -= 1.0;
        let r = w.r();
        let g = Glimpse {
            pos: r.pos,
            vel: r.vel,
            yaw: r.yaw,
            act: r.act,
            open: r.open_t > 0.0 || r.act == Act::Strike && !r.live && !r.hit && r.act_t > r.act_hit,
            running: r.running,
        };
        w.seen_at = (w.seen_at + 1) % MEMORY as u8;
        w.seen[w.seen_at as usize] = g;
    }

    fn teammate_act(&mut self, i: usize, dt: f32) {
        let p = &mut self.p[i];
        if p.act == Act::Bench {
            return;
        }
        p.act_t += dt;
        slide_to_rest(p, 20.0, dt);
        p.pos += p.vel * dt;
    }

    fn bodies(&mut self) {
        let w = &mut self.w;
        let ri = w.raider as usize;
        let foes = w.defenders();
        for i in foes.clone() {
            for j in i + 1..foes.end {
                if w.p[i].solid() && w.p[j].solid() {
                    push_apart(&mut w.p, i, j, 0.5);
                }
            }
        }
        let free = !matches!(w.p[ri].act, Act::Struggle | Act::Pinned | Act::Slide) && w.p[ri].y < 0.45;
        if !free || !matches!(w.phase, Phase::Intro | Phase::Raid) {
            return;
        }
        let mut caught = None;
        for i in foes {
            if !w.p[i].solid() || w.p[i].spent {
                continue;
            }
            let gap = (w.p[i].pos - w.p[ri].pos).norm_or(V2::ZERO);
            let closing = w.p[ri].vel.dot(gap);
            let square = w.p[i].facing().dot(-gap) > 0.3;
            if push_apart(&mut w.p, ri, i, 0.4) && closing > T.walk_in_speed && square && w.p[i].act == Act::Move && w.p[ri].safe_t == 0.0 {
                caught = Some(i);
            }
        }
        // Running into a man who is set for it is as good as being tackled.
        if let Some(i) = caught
            && self.phase == Phase::Raid
            && !self.guided()
        {
            let p = &mut self.p[i];
            p.tackle = TackleKind::Waist;
            p.dir = p.facing();
            p.vel = V2::ZERO;
            p.live = true;
            p.start(Act::Tackle, T.hold(TackleKind::Waist).active, 0.0);
            p.clasp = T.walk_in_ticks;
            self.telegraph(i);
        }
    }

    /// Two men holding hands stay within an arm of each other, and let go when either is busy.
    fn hold_hands(&mut self) {
        for i in self.defenders() {
            self.p[i].link = NOBODY;
        }
        if !matches!(self.phase, Phase::Intro | Phase::Raid) {
            return;
        }
        for (a, b) in self.chains().into_iter().flatten() {
            let d = self.p[b].pos - self.p[a].pos;
            if d.len() > T.link_reach {
                continue;
            }
            self.p[a].link = b as i8;
            self.p[b].link = a as i8;
            let over = d.len() - 1.35;
            if over > 0.0 {
                let pull = d.norm_or(V2::ZERO) * (over * 0.06);
                self.p[a].pos += pull;
                self.p[b].pos += -pull;
            }
        }
    }
}

/// Presses are remembered for a few ticks so an early thumb still counts, and for as long as a hit stop holds the picture still.
fn latch(p: &mut Player, input: &Input, frozen: bool) {
    let edge = |now: bool, was: bool, buf: u8| if now && !was { T.buffer_ticks } else { buf.saturating_sub(!frozen as u8) };
    p.buf_touch = edge(input.touch, p.was_touch, p.buf_touch);
    p.buf_dodge = edge(input.dodge, p.was_dodge, p.buf_dodge);
    p.buf_burst = edge(input.burst, p.was_burst, p.buf_burst);
    p.wish = input.stick;
    p.was_touch = input.touch;
    p.was_dodge = input.dodge;
    p.was_burst = input.burst;
}

fn push_apart(p: &mut [Player; PLAYERS], a: usize, b: usize, share: f32) -> bool {
    let d = p[b].pos - p[a].pos;
    let l = d.len();
    let gap = T.body * 2.0;
    if l >= gap {
        return false;
    }
    let n = d.norm_or(v2(1.0, 0.0));
    let over = gap - l;
    p[a].pos += n * (-over * share);
    p[b].pos += n * (over * (1.0 - share));
    let closing = (p[a].vel - p[b].vel).dot(n);
    if closing > 0.0 {
        p[a].vel += n * (-closing * share);
        p[b].vel += n * (closing * (1.0 - share));
    }
    true
}
