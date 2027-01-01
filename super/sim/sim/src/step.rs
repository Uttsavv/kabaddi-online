use crate::kinds::*;
use crate::math::*;
use crate::tune::{Gait, T, TICK};
use crate::world::*;

pub(crate) fn swing_round(p: &mut Player, face: f32, gait: &Gait, dt: f32) {
    let most = lerp(gait.turn_still, gait.turn_run, sat(p.vel.len() / gait.forward));
    let spin = (wrap(face - p.yaw) * T.turn_ease).clamp(-most, most);
    p.spin = toward(p.spin, spin, T.turn_accel * dt);
    p.yaw = wrap(p.yaw + p.spin * dt);
}

pub(crate) fn locomote(p: &mut Player, stick: V2, face: f32, gait: &Gait, boost: f32, dt: f32) {
    let stick = stick.clamp_len(1.0);
    let speed = p.vel.len();
    swing_round(p, face, gait, dt);
    let way = stick.norm_or(V2::ZERO);
    let c = way.dot(p.facing());
    let top = if c >= 0.0 { lerp(gait.side, gait.forward, c * c) } else { lerp(gait.side, gait.back, c * c) };
    let goal = stick * (top * boost);
    let dv = goal - p.vel;
    let accel = if goal.len() < 0.05 || dv.dot(p.vel) < 0.0 && way.dot(p.vel) < 0.3 * speed {
        gait.brake
    } else if speed > 2.5 && way.dot(p.vel) < 0.8 * speed {
        gait.cut
    } else {
        lerp(gait.accel, gait.accel_top, sat(speed / gait.forward))
    };
    p.vel += dv.clamp_len(accel * dt);
}

pub(crate) fn slide_to_rest(p: &mut Player, friction: f32, dt: f32) {
    let l = p.vel.len();
    p.vel = p.vel.norm_or(V2::ZERO) * (l - friction * dt).max(0.0);
}

/// Brings a man up to a burst of speed in a few ticks, so that a leg can push off.
pub(crate) fn drive(p: &mut Player, want: V2, dt: f32) {
    p.vel += (want - p.vel).clamp_len(T.launch * dt);
}

impl World {
    /// Balanced and square to the raider, with the nerve to take him on.
    pub(crate) fn braced(&self, i: usize) -> bool {
        let p = &self.p[i];
        let square = p.facing().dot((self.r().pos - p.pos).norm_or(p.facing())) > 0.4;
        square && p.set() && (p.human || p.brain.nerve > T.level(self.difficulty()).brace) && !self.immune(TackleKind::Block)
    }
}

impl Sim {
    /// Advances one 60 Hz tick. `None` leaves that player to the robots.
    pub fn step(&mut self, people: &[Option<Input>; PLAYERS]) {
        self.event_count = 0;
        if self.phase == Phase::Over {
            self.tick += 1;
            self.flow = 1.0;
            for p in &mut self.p {
                p.act_t += TICK;
            }
            return;
        }
        self.tick += 1;
        self.run_clock();
        let dt = TICK * self.flow;
        let lead_dt = TICK * self.pace;
        self.time += dt;
        self.phase_t += dt;
        self.remember(self.w.flow);
        let frozen = self.w.flow <= T.stop_flow;
        self.squad_think(dt);
        let mirror = if self.raiding == 1 { -1.0 } else { 1.0 };
        for (i, person) in people.iter().enumerate() {
            let input = match person {
                Some(h) => {
                    let ok = h.stick.x.is_finite() && h.stick.z.is_finite();
                    Input { stick: if ok { (h.stick * mirror).clamp_len(1.0) } else { V2::ZERO }, ..*h }
                }
                None if self.p[i].raider => self.pilot_think(lead_dt),
                None if self.p[i].side != self.raiding => self.defender_think(i, dt),
                None => Input::default(),
            };
            let p = &mut self.p[i];
            p.human = person.is_some();
            latch(p, &input, frozen);
            if self.p[i].raider {
                self.raider_act(&input, lead_dt);
            } else if self.p[i].side != self.raiding {
                self.defender_act(i, &input, if person.is_some() { lead_dt } else { dt });
            } else {
                self.teammate_act(i, dt);
            }
        }
        self.stand_up(dt);
        self.pile_step(dt);
        self.bodies();
        self.weigh(dt);
        self.rules_step(dt, lead_dt);
        self.sense_step(dt);
    }

    /// The moment a raid leaves three men standing they rise to it, once.
    fn stand_up(&mut self, dt: f32) {
        self.rally_t = (self.rally_t - dt).max(0.0);
        if self.stood || self.phase != Phase::Raid || !self.last_stand() || self.tags == 0 || self.active() == 0 {
            return;
        }
        self.stood = true;
        self.slow = self.slow.max(T.stand_ticks);
        self.slow_flow = T.stand_flow;
        self.slow_pace = T.lead_pace;
        for i in self.defenders() {
            self.p[i].brain.nerve = 1.0;
        }
        self.squad.heat += 0.8;
        self.squad.cool = 0.0;
    }

    fn run_clock(&mut self) {
        let w = &mut self.w;
        if w.opening > 0 {
            w.opening -= 1;
            w.flow = T.stop_flow;
            w.pace = T.stop_flow;
            return;
        }
        if w.stop > 0 {
            w.stop -= 1;
            w.flow = T.stop_flow;
            w.pace = T.stop_flow;
            return;
        }
        let (flow, pace) = if w.phantom > 0 {
            w.phantom -= 1;
            (T.phantom_flow, T.phantom_raider)
        } else if w.zone > 0 {
            w.zone -= 1;
            (T.zone_flow, T.zone_raider)
        } else if w.broke > 0 {
            w.broke -= 1;
            (T.broke_flow, T.zone_raider)
        } else if w.slow > 0 {
            w.slow -= 1;
            (w.slow_flow, w.slow_pace)
        } else if w.phase == Phase::Raid && w.awake() {
            (T.awake_flow, 1.0)
        } else {
            (1.0, 1.0)
        };
        let settle = |x: f32, to: f32| if x <= T.stop_flow || to < x { to } else { toward(x, to, 0.07) };
        w.flow = settle(w.flow, flow);
        w.pace = settle(w.pace, pace);
    }

    pub(crate) fn hit_stop(&mut self, ticks: u8) {
        self.stop = self.stop.max(ticks);
    }

    /// Lets a moment that decides the raid hang in the air.
    pub(crate) fn hang(&mut self) {
        self.slow_to(T.hang_ticks, T.hang_flow);
    }

    pub(crate) fn hush(&mut self) {
        self.slow_to(T.hush_ticks, T.hush_flow);
    }

    pub(crate) fn slow_to(&mut self, ticks: u16, flow: f32) {
        if self.phantom == 0 && self.zone == 0 {
            self.slow = ticks;
            self.slow_flow = flow;
            self.slow_pace = T.lead_pace;
        }
    }

    fn remember(&mut self, flow: f32) {
        let w = &mut self.w;
        w.seen_acc += flow;
        if w.seen_acc < 1.0 {
            return;
        }
        w.seen_acc -= 1.0;
        let open = w.raider_open();
        let r = w.r();
        let g = Glimpse { pos: r.pos, vel: r.vel, yaw: r.yaw, act: r.act, act_t: r.act_t, charge: r.charge, open };
        w.seen_at = (w.seen_at + 1) % MEMORY as u8;
        w.seen[w.seen_at as usize] = g;
    }

    /// Who is on his feet and ready, and who has his weight going the wrong way.
    fn weigh(&mut self, dt: f32) {
        for p in &mut self.p {
            let turned = p.vel - p.drift;
            let way = p.drift.norm_or(V2::ZERO);
            let against = (-turned.dot(way)).max(0.0) + turned.dot(way.right()).abs();
            let pace = p.drift.len();
            p.drift = p.vel;
            // He saw it coming, so he lands ready.
            if p.act == Act::Dodge && p.steady {
                p.poise = 1.0;
                continue;
            }
            let most = match p.act {
                Act::Whiff | Act::Stagger | Act::Blown | Act::Down | Act::Rise | Act::Tackle | Act::Struggle | Act::Pinned => 0.0,
                Act::Strike if p.launched => 0.0,
                Act::Dodge | Act::Leap => T.poise_hop,
                Act::Feint => 0.5,
                _ => lerp(1.0, T.poise_run, ramp(p.vel.len(), 2.6, 5.4)),
            };
            let lost = turned.len() * T.poise_cost + against * T.poise_against * ramp(pace, 0.8, 3.6);
            p.poise = (p.poise - lost + dt / T.poise_back).clamp(0.0, most.max(p.poise - 6.0 * dt));
        }
    }

    fn bodies(&mut self) {
        let before = self.p.map(|p| p.pos);
        let home = before.map(|at| at.x >= 0.0);
        self.shove_apart();
        self.chain_catch();
        self.stand_clear();
        self.stop_at_pile();
        self.stand_beside();
        self.make_room();
        let over = self.phase == Phase::Result;
        for (p, was) in self.p.iter_mut().zip(before) {
            p.pos = was + (p.pos - was).clamp_len(GIVE);
        }
        let line = self.side_line() - 0.05;
        for i in self.defenders() {
            let p = &mut self.p[i];
            if p.active() && p.act != Act::Hold {
                let near = if p.pos.x < -T.stray && !home[i] { p.pos.x } else { 0.1 };
                let over = if p.act == Act::Rise || over { p.pos.x - T.back_over * TICK } else { 0.0 };
                let deep = (T.court.half_length - 0.02).max(over);
                p.pos.x = p.pos.x.max(near.min((p.pos.x + T.back_over * TICK).max(0.02))).min(deep);
                let wide = line.max(p.pos.z.abs() - T.back_over * TICK);
                p.pos.z = p.pos.z.clamp(-wide, wide);
            }
        }
    }

    /// From the raider's body to `at`: a man on the mat is as long as he is tall.
    pub(crate) fn off_body(&self, at: V2) -> V2 {
        let r = self.r();
        let long = T.half_length * self.low;
        let gap = at - r.pos;
        gap - r.facing() * gap.dot(r.facing()).clamp(-long, long)
    }

    /// Nobody walks over a man on the mat: once the pile is full the rest pull up in a ring round it.
    fn stand_clear(&mut self) {
        if self.r().act != Act::Struggle && self.r().act != Act::Pinned {
            return;
        }
        let full = self.holders() >= T.max_holders as usize || self.r().act == Act::Pinned;
        let room = lerp(T.body * 2.0, if full { T.pile_ring } else { T.pile_reach }, self.low);
        let at = self.r().pos;
        let watched = self.r().human;
        let clear = lerp(T.held_clear, T.pile_clear, self.low);
        for i in self.defenders() {
            let beside = self.off_body(self.p[i].pos);
            let p = &mut self.w.p[i];
            if !p.solid() || matches!(p.act, Act::Hold | Act::Tackle) {
                continue;
            }
            if full && p.act == Act::Windup && !p.human && !p.heaped {
                p.go(Act::Move);
            }
            if full && !p.human && !p.heaped {
                p.brain.plan = Plan::Stalk;
            }
            let gap = p.pos - at;
            // The way home is what a held raider is looking at, so those who are not on him leave it open.
            if watched && p.act != Act::Windup && gap.x < 0.0 && gap.z.abs() < T.pile_lane {
                p.pos.z += T.pile_back * TICK * if gap.z < 0.0 { -1.0 } else { 1.0 };
            }
            let waits = p.act == Act::Move && p.brain.plan == Plan::Stalk && !p.human;
            let (gap, room) = if waits { (beside, clear) } else { (gap, room) };
            let short = room - gap.len();
            if short > 0.0 {
                let out = gap.norm_or(v2(1.0, 0.0));
                p.pos += out * short.min(T.pile_back * TICK);
                p.vel += out * (-p.vel.dot(out)).max(0.0);
            }
            if !waits {
                continue;
            }
            for j in self.defenders() {
                if self.p[j].act != Act::Hold {
                    continue;
                }
                let gap = self.p[i].pos - self.p[j].pos;
                let short = T.holder_clear - gap.len();
                if short > 0.0 {
                    let out = gap.norm_or(v2(1.0, 0.0));
                    let p = &mut self.w.p[i];
                    p.pos += out * short.min(T.pile_back * TICK);
                    p.vel += out * (-p.vel.dot(out)).max(0.0);
                }
            }
        }
    }

    /// A dive that finds the raider already held ends at the first man there: he joins the hold or drops where he is.
    fn stop_at_pile(&mut self) {
        if !matches!(self.r().act, Act::Struggle | Act::Pinned) {
            return;
        }
        let ri = self.raider as usize;
        for i in self.defenders() {
            if !matches!(self.p[i].act, Act::Tackle | Act::Whiff) {
                continue;
            }
            let past = (self.p[i].pos - self.r().pos).dot(self.p[i].dir) > 0.0;
            for j in self.defenders().chain([ri]) {
                if !matches!(self.p[j].act, Act::Hold | Act::Struggle | Act::Pinned) {
                    continue;
                }
                let gap = self.p[i].pos - self.p[j].pos;
                let out = gap.norm_or(-self.p[i].dir);
                if self.p[i].act == Act::Tackle && self.p[i].clasp == 0 && gap.len() < T.beside + T.lean && (past || gap.len() < T.beside || out.dot(self.p[i].dir) < 0.0) {
                    let near = (self.p[i].pos - self.r().pos).len() < T.pile_join;
                    if near && self.p[i].live && self.r().act == Act::Struggle && (self.p[i].heaped || self.holders() < T.max_holders as usize) {
                        self.grab(i);
                        break;
                    }
                    self.p[i].vel = self.p[i].vel.clamp_len(T.pile_drop);
                    self.miss(i);
                }
                let short = T.beside - gap.len();
                if short > 0.0 {
                    let p = &mut self.p[i];
                    p.vel = p.vel.clamp_len(T.pile_drop);
                    p.vel += out * (-p.vel.dot(out)).max(0.0);
                    let back = p.pos.x.min(T.stray);
                    p.pos += out * short.min(T.pile_back * TICK);
                    p.pos.x = p.pos.x.max(back);
                }
            }
        }
    }

    /// Those who get up to celebrate do it beside the men still lying there, not in their legs.
    fn stand_beside(&mut self) {
        if self.phase != Phase::Result {
            return;
        }
        let ri = self.raider as usize;
        let r = self.p[ri];
        for i in 0..PLAYERS {
            let rising = self.p[i].act == Act::Rise;
            if !(self.p[i].solid() || rising) || matches!(self.p[i].act, Act::Pinned | Act::Struggle) {
                continue;
            }
            for j in self.defenders().chain([ri]).filter(|&j| j != i) {
                let lying = self.p[j];
                let legs = match lying.act {
                    Act::Hold if self.low >= 0.5 => (lying.pos - r.pos).norm_or(-lying.facing()),
                    Act::Pinned | Act::Down => -lying.facing(),
                    Act::Whiff if lying.dives() => -lying.facing(),
                    _ => continue,
                };
                let gap = self.p[i].pos - lying.pos;
                let gap = gap - legs * gap.dot(legs).clamp(-T.lying[0], T.lying[1]);
                let short = T.beside - gap.len();
                if short > 0.0 {
                    // A man on his hands and knees backs straight off the pile; one on his feet steps round it.
                    let out = if rising && i != ri { self.p[i].pos - r.pos } else { gap };
                    self.w.p[i].pos += out.norm_or(legs.right()) * short.min(T.pile_back * TICK);
                }
            }
        }
    }

    /// The raider's own men step aside for him as he runs in among them.
    fn make_room(&mut self) {
        if self.phase != Phase::Result || self.outcome != Outcome::Escape {
            return;
        }
        let ri = self.raider as usize;
        let (at, ahead) = (self.r().pos, self.r().vel * T.welcome_lead);
        let host = self.greeter().map_or(at, |i| self.p[i].pos);
        let mates = self.raiding as usize * TEAM;
        for i in (mates..mates + TEAM).filter(|&i| i != ri) {
            let p = &mut self.w.p[i];
            if !p.on_mat {
                continue;
            }
            let greets = i as i8 == self.w.greets;
            let spots = if greets { [(at, T.greet - 0.02); 3] } else { [(at, T.welcome), (at + ahead, T.welcome), (host, T.greet)] };
            for (spot, room) in spots {
                let gap = p.pos - spot;
                let short = room - gap.len();
                if short > 0.0 {
                    p.pos += gap.norm_or(v2(0.0, 1.0)) * short.min(T.step_aside * TICK);
                }
            }
        }
    }

    fn shove_apart(&mut self) {
        let runs = self.hand_free();
        let w = &mut self.w;
        let ri = w.raider as usize;
        let foes = w.defenders();
        let result = w.phase == Phase::Result;
        for _ in 0..2 {
            for i in foes.clone() {
                if !takes_room(&w.p[i]) {
                    continue;
                }
                for j in i + 1..foes.end {
                    if takes_room(&w.p[j]) {
                        let either = |acts: &[Act]| [i, j].iter().any(|&k| acts.contains(&w.p[k].act));
                        let extra = if either(&[Act::Celebrate]) || result && either(&[Act::Rise]) {
                            T.cheer
                        } else if either(&[Act::Windup, Act::Tackle, Act::Whiff]) {
                            T.lean
                        } else {
                            T.elbows
                        };
                        push_apart(&mut w.p, i, j, 0.5, T.body * 2.0 + extra);
                    }
                }
            }
        }
        let free = !matches!(w.p[ri].act, Act::Struggle | Act::Pinned) && w.p[ri].y < 0.45;
        if !free || !matches!(w.phase, Phase::Intro | Phase::Raid) {
            return;
        }
        let mut brushed = None;
        let mut caught = None;
        for i in foes {
            if !w.p[i].solid() {
                continue;
            }
            let closing = w.p[ri].vel.dot((w.p[i].pos - w.p[ri].pos).norm_or(V2::ZERO));
            let meets = runs && !w.p[i].touched && matches!(w.p[i].act, Act::Move | Act::Stagger | Act::Whiff | Act::Dodge) && !w.braced(i);
            if meets && closing > T.brush_speed.max(0.8 * w.p[ri].vel.len()) && (w.p[i].pos - w.p[ri].pos).len() < T.hand_reach {
                brushed = Some(i);
                continue;
            }
            let reaching = w.p[ri].act == Act::Strike;
            let leaning = reaching || matches!(w.p[ri].act, Act::Feint | Act::Dodge | Act::Leap) || matches!(w.p[i].act, Act::Windup | Act::Tackle | Act::Whiff);
            if push_apart(&mut w.p, ri, i, 0.35, T.body * 2.0 + if leaning { T.lean_in } else { 0.0 }) && closing > 1.5 {
                match w.p[i].act {
                    Act::Windup if !reaching && w.p[i].act_t > 0.2 && !w.immune(w.p[i].tackle) => caught = Some(i),
                    Act::Tackle | Act::Windup => {}
                    Act::Move if !reaching && closing > T.brush_speed && w.braced(i) => caught = Some(i),
                    _ if closing > T.brush_speed => brushed = Some(i),
                    _ => {}
                }
            }
        }
        // Running into a man who is set for it is as good as being tackled.
        if let Some(i) = caught
            && self.phase == Phase::Raid
        {
            self.walk_into(i);
        } else if let Some(i) = brushed
            && self.phase == Phase::Raid
        {
            self.brush(i);
        }
    }

    /// The raider runs into defender `i`, who closes his arms on him.
    pub(crate) fn walk_into(&mut self, i: usize) {
        let kind = self.choose_tackle(i);
        let p = &mut self.p[i];
        let waiting = p.act == Act::Move;
        if waiting {
            p.tackle = kind;
        }
        p.dir = p.facing();
        p.vel = V2::ZERO;
        p.live = true;
        p.start(Act::Tackle, T.hold(kind).active, 0.0);
        p.clasp = if waiting { T.walk_in_ticks } else { T.clasp_ticks };
        if waiting {
            let e = Event { kind: EventKind::Telegraph, actor: i as i8, target: self.raider as i8, tackle: kind, pos: self.p[i].pos, ..Event::default() };
            self.emit(e);
        }
    }

    pub(crate) fn raider_can_act(&self) -> bool {
        self.phase == Phase::Raid
    }
}

/// Presses are remembered for a few ticks so an early thumb still counts, and for as long as a hit stop holds the picture still.
fn latch(p: &mut Player, input: &Input, frozen: bool) {
    let edge = |now: bool, was: bool, buf: u8| if now && !was { T.buffer_ticks } else { buf.saturating_sub(!frozen as u8) };
    p.buf_attack = edge(input.attack, p.was_attack, p.buf_attack);
    p.buf_evade = edge(input.evade, p.was_evade, p.buf_evade);
    p.buf_awaken = edge(input.awaken, p.was_awaken, p.buf_awaken);
    p.held_ticks = if input.attack { p.held_ticks.saturating_add(1) } else { 0 };
    p.wish = input.stick;
    p.was_attack = input.attack;
    p.was_evade = input.evade;
    p.was_awaken = input.awaken;
}

/// The most two men move apart in one tick: a man who comes down from a leap on top of another eases him aside.
const GIVE: f32 = 0.2;

/// Two men getting up off the same spot need room as much as two who stand.
fn takes_room(p: &Player) -> bool {
    p.solid() || p.on_mat && p.act == Act::Rise
}

fn push_apart(p: &mut [Player; PLAYERS], a: usize, b: usize, share: f32, gap: f32) -> bool {
    let d = p[b].pos - p[a].pos;
    let l = d.len();
    if l >= gap {
        return false;
    }
    let n = d.norm_or(v2(1.0, 0.0));
    let easy = |q: &Player| matches!(q.act, Act::Rise | Act::Celebrate);
    let most = if easy(&p[a]) && easy(&p[b]) { T.pile_back * TICK } else { GIVE };
    let over = (gap - l).min(most);
    p[a].pos += n * (-over * share);
    p[b].pos += n * (over * (1.0 - share));
    let closing = (p[a].vel - p[b].vel).dot(n);
    if closing > 0.0 {
        p[a].vel += n * (-closing * share);
        p[b].vel += n * (closing * (1.0 - share));
    }
    true
}
