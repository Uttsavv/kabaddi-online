//! Movement, touches, tackles, holds and body contact.
use crate::math::{V, atan2, wrap};
use crate::state::*;
use crate::tuning::{self as t, court};

fn drive(p: &mut Player, want: V, dt: f32, grip: f32) {
    let d = want - p.vel;
    let l = d.len();
    if l < 1e-5 {
        return;
    }
    let speeding = want.dot(p.vel) > 0.0 && want.len() >= p.vel.len();
    let rate = if speeding { t::ACCEL } else { t::BRAKE } * skill(p.stats.agi) * grip * dt;
    p.vel = p.vel + d * (rate.min(l) / l);
}
fn turn(p: &mut Player, a: f32, dt: f32, rate: f32) {
    p.yaw = wrap(p.yaw + wrap(a - p.yaw).clamp(-rate * dt, rate * dt));
}
pub fn bearing(from: &Player, to: &Player) -> f32 {
    (to.pos - from.pos).angle()
}
/// Is `who` behind this player's back?
pub fn behind(p: &Player, who: &Player) -> bool {
    wrap(bearing(p, who) - p.yaw).abs() > 1.7
}
fn speed_of(p: &Player) -> f32 {
    skill(p.stats.spd) * if p.boost > 0.0 { t::BOOST } else { 1.0 }
}
pub fn tackle_of(k: Kind) -> &'static t::Tackle {
    match k {
        Kind::Ankle => &t::ANKLE,
        Kind::Thigh => &t::THIGH,
        Kind::Waist => &t::WAIST,
        Kind::Push => &t::PUSH,
        Kind::Chain => &t::CHAIN,
        _ => &t::DIVE,
    }
}
/// Distance from a point to a segment, and how far along it the closest spot is.
pub fn seg_dist(p: V, a: V, b: V) -> (f32, f32) {
    let ab = b - a;
    let u = ((p - a).dot(ab) / ab.dot(ab).max(1e-6)).clamp(0.0, 1.0);
    (p.dist(a + ab * u), u)
}

pub struct Threat {
    pub by: usize,
    pub kind: Kind,
    pub eta: f32,
}

impl Match {
    pub(crate) fn play(&mut self, dt: f32) {
        let live = self.phase == Phase::Raid;
        for i in 0..14 {
            let p = &mut self.players[i];
            p.t += dt;
            p.cool = (p.cool - dt).max(0.0);
            p.boost = (p.boost - dt).max(0.0);
            p.call = (p.call - dt).max(0.0);
            let raider = p.id as i8 == self.raider;
            if !live || p.out || (p.team == self.att && !raider) {
                self.offstage(i, dt);
            } else if raider {
                self.raid(i, dt);
            } else {
                self.defend(i, dt);
            }
            let p = &mut self.players[i];
            if !(live && matches!(p.st, St::Held | St::Hold)) {
                p.pos = p.pos + p.vel * dt;
            }
        }
        if live {
            self.chains();
            self.struggle(dt);
        }
        self.bodies(live);
        if live {
            self.fence();
        }
    }

    pub fn nearest_defender(&self, to: V) -> Option<&Player> {
        self.defenders().min_by(|a, b| a.pos.dist(to).total_cmp(&b.pos.dist(to)))
    }

    /// The game picks who you reach for: the man you point at, or the closest one the stick leans toward.
    pub fn pick_target(&self, r: &Player, max: f32) -> Option<usize> {
        let aimed = usize::try_from(r.input.aim).ok().and_then(|a| self.players.get(a));
        if let Some(a) = aimed.filter(|a| !a.out && a.team != r.team && a.pos.dist(r.pos) < max) {
            return Some(a.id as usize);
        }
        let score = |d: &Player| {
            let v = d.pos - r.pos;
            let lean = if r.input.stick.len() > 0.25 { v.unit_or(V::default()).dot(r.input.stick.unit_or(V::default())) } else { 0.0 };
            v.len() - 0.55 * lean + if d.touched { 0.7 } else { 0.0 }
        };
        self.defenders().filter(|d| d.pos.dist(r.pos) < max).min_by(|a, b| score(a).total_cmp(&score(b))).map(|d| d.id as usize)
    }

    /// The tackle that will land soonest. It decides which dodge comes out, the warning on screen and what robots react to.
    pub fn threat(&self) -> Option<Threat> {
        let r = self.raider()?;
        self.defenders()
            .filter(|d| d.st == St::Tackle && d.hit == 0)
            .filter_map(|d| {
                let c = tackle_of(d.kind);
                let q = d.pos.dist(r.pos);
                let eta = (d.wind - d.t).max(0.0) + (q - c.reach).max(0.0) / c.speed;
                (d.t < d.wind + c.live && q < 3.2 && eta < 0.75).then_some(Threat { by: d.id as usize, kind: d.kind, eta })
            })
            .min_by(|a, b| a.eta.total_cmp(&b.eta))
    }

    fn raid(&mut self, i: usize, dt: f32) {
        let mut p = self.players[i];
        let press = core::mem::take(&mut p.input.press);
        let stick = p.input.stick;
        let ml = stick.len();
        let home = side(p.team);
        let into = -stick.x * home;
        let speed = speed_of(&p) * (1.0 + 0.08 * self.chant);
        let near = self.nearest_defender(p.pos).copied();
        match p.st {
            St::Move => {
                let running = into < -0.55 && ml > 0.8;
                let max = if running {
                    t::RAID_RUN
                } else if into >= 0.0 {
                    t::RAID_FWD * into + t::RAID_SIDE * (1.0 - into)
                } else {
                    t::RAID_BACK
                };
                drive(&mut p, stick * (max * speed), dt, 1.0);
                let flee = running && p.vel.len() > 3.0;
                let face = if flee { p.vel.angle() } else { near.map_or(p.yaw, |n| bearing(&p, &n)) };
                turn(&mut p, face, dt, if running { 9.0 } else { t::TURN });
                if press & (btn::A | btn::B) != 0 {
                    let (st, c) = if press & btn::A != 0 { (St::Tag, &t::TAG) } else { (St::Kick, &t::KICK) };
                    let target = self.pick_target(&p, c.reach + 0.75);
                    p.set(st, Kind::None);
                    p.target = target.map_or(-1, |q| q as i8);
                    if let Some(q) = target {
                        p.vel = p.vel * 0.6 + V::from_angle(bearing(&p, &self.players[q])) * c.lunge;
                    }
                    self.emit(Ev::Swing, i as i8, p.target, Kind::None, u8::from(st == St::Kick), p.pos);
                } else if press & btn::C != 0 && p.cool <= 0.0 {
                    self.dodge(&mut p);
                }
            }
            St::Tag | St::Kick => {
                let c = if p.st == St::Tag { &t::TAG } else { &t::KICK };
                let pace = if p.st == St::Tag { 2.6 } else { 1.6 };
                drive(&mut p, stick * (pace * speed), dt, 0.42);
                let live = p.t >= c.wind && p.t <= c.live;
                let reach = c.reach * skill(p.stats.rch);
                if let Ok(q) = usize::try_from(p.target) {
                    let to = bearing(&p, &self.players[q]);
                    turn(&mut p, to, dt, 18.0);
                    if live {
                        self.reach(&mut p, q, reach);
                    }
                }
                // An outstretched hand also catches anyone else it sweeps past.
                for q in 0..14 {
                    let d = &self.players[q];
                    if live && p.hit == 0 && d.team != p.team && !d.out && q as i8 != p.target && wrap(bearing(&p, d) - p.yaw).abs() < 0.5 {
                        self.reach(&mut p, q, reach * 0.82);
                    }
                }
                if press & btn::C != 0 && p.cool <= 0.0 && p.t > c.live {
                    self.dodge(&mut p);
                } else if p.t >= c.end {
                    p.set(St::Move, Kind::None);
                }
            }
            St::Dodge => {
                let v = t::DODGE_SPEED * speed * if p.t < t::DODGE_FREE { 1.0 } else { 0.55 };
                let dir = p.dir;
                drive(&mut p, dir * v, dt, 2.0);
                if let Some(n) = near {
                    let a = bearing(&p, &n);
                    let rate = if p.kind == Kind::Duck { 4.0 } else { 10.0 };
                    turn(&mut p, a, dt, rate);
                }
                if p.t >= t::DODGE_END {
                    p.set(St::Move, Kind::None);
                }
            }
            St::Held => {
                if press != 0 && self.tick - p.pressed >= t::MASH_GAP {
                    p.pressed = self.tick;
                    self.tug += t::TUG_MASH * skill(p.stats.str) / (self.holders().count() as f32 * 0.72).max(1.0);
                }
            }
            St::Stumble => {
                drive(&mut p, V::default(), dt, 0.16);
                if p.t > p.wind {
                    p.set(St::Move, Kind::None);
                }
            }
            _ => drive(&mut p, V::default(), dt, 1.0),
        }
        self.players[i] = p;
    }

    fn defend(&mut self, i: usize, dt: f32) {
        let Some(r) = self.raider().copied() else { return };
        let mut p = self.players[i];
        let press = core::mem::take(&mut p.input.press);
        let stick = p.input.stick;
        let ml = stick.len();
        let speed = speed_of(&p);
        let d = p.pos.dist(r.pos);
        match p.st {
            St::Move => {
                let chase = !self.touches.is_empty() || p.call > 0.0 || (!p.robot() && ml > 0.95);
                let max = if chase { t::DEF_CHASE } else { t::DEF_MOVE } * if d < 1.5 && !chase { 0.85 } else { 1.0 };
                drive(&mut p, stick * (max * speed), dt, 1.0);
                let to = bearing(&p, &r);
                let sprint = p.vel.len() > 4.0 && wrap(p.vel.angle() - to).abs() < 1.9;
                let face = if sprint { p.vel.angle() } else { to };
                turn(&mut p, face, dt, t::TURN);
                if press & btn::A != 0 && p.cool <= 0.0 {
                    let kind = tackle_kind(&p, &r);
                    p.set(St::Tackle, kind);
                    p.wind = tackle_of(kind).wind + if p.robot() { t::LEVELS[self.cfg.level[p.team as usize] as usize].tell } else { 0.0 };
                    p.dir = V::from_angle(to);
                    p.cool = t::TACKLE_COOL;
                    p.target = r.id as i8;
                    self.emit(Ev::Tackle, i as i8, r.id as i8, kind, 0, p.pos);
                } else if press & btn::B != 0 && self.call_cool[p.team as usize] <= 0.0 {
                    self.call_team(i, &r);
                } else if press & btn::C != 0 && p.cool <= 0.0 {
                    p.set(St::Hop, Kind::None);
                    p.dir = if ml > 0.3 { stick * (1.0 / ml) } else { V::from_angle(bearing(&r, &p)) };
                    p.cool = t::HOP_COOL;
                } else if press & btn::D != 0 && !p.robot() {
                    self.switch_man(&mut p, &r);
                }
            }
            St::Hop => {
                let v = t::HOP_SPEED * speed * if p.t < t::HOP_FREE { 1.0 } else { 0.3 };
                let dir = p.dir;
                drive(&mut p, dir * v, dt, 2.0);
                let a = bearing(&p, &r);
                turn(&mut p, a, dt, t::TURN);
                if p.t > t::HOP_END {
                    p.set(St::Move, Kind::None);
                }
            }
            St::Tackle => {
                self.players[i] = p;
                return self.tackle(i, r.id as usize, dt);
            }
            St::Hold => {
                if press != 0 && self.tick - p.pressed >= t::MASH_GAP {
                    p.pressed = self.tick;
                    self.tug -= t::TUG_HOLD_MASH * skill(p.stats.tkl);
                }
            }
            St::Down | St::Stumble => {
                drive(&mut p, V::default(), dt, 0.33);
                if p.t > p.wind {
                    p.set(St::Move, Kind::None);
                } else if press & btn::D != 0 && !p.robot() {
                    self.switch_man(&mut p, &r);
                }
            }
            _ => drive(&mut p, V::default(), dt, 1.0),
        }
        self.players[i] = p;
    }

    /// Between raids, on the bench and in celebration: walk to the spot and face the play.
    fn offstage(&mut self, i: usize, dt: f32) {
        let mut p = self.players[i];
        p.input.press = 0;
        if matches!(self.phase, Phase::Result | Phase::Over) {
            let over = self.phase == Phase::Over;
            let lying = match p.st {
                St::Held | St::Hold => p.t < 1.5,
                St::Down | St::Stumble => p.t < 1.2,
                _ => false,
            };
            if !lying {
                if !matches!(p.st, St::Move | St::Cheer | St::Sad) {
                    p.set(St::Move, Kind::None);
                }
                let won = if over { self.winner } else { self.res.team };
                let star = over || self.res.star == p.id as i8;
                if p.st == St::Move && p.t > 0.25 {
                    if won == p.team as i8 && !p.out && (star || self.res.big != Big::None || p.slot.is_multiple_of(3)) {
                        p.set(St::Cheer, Kind::None);
                    } else if (over && won >= 0 && won != p.team as i8) || self.res.loser == p.id as i8 {
                        p.set(St::Sad, Kind::None);
                    }
                }
            }
            drive(&mut p, V::default(), dt, 0.6);
        } else {
            if p.st != St::Move {
                p.set(St::Move, Kind::None);
            }
            let to = self.home(i) - p.pos;
            let d = to.len();
            let v = if d < 0.06 { 0.0 } else { (d * 3.2).min(3.4) };
            drive(&mut p, to.unit_or(V::default()) * v, dt, 0.5);
            let watching = self.phase == Phase::Raid && p.team == self.att && !p.out;
            let face = match self.raider() {
                _ if p.out && v < 0.6 => crate::math::PI / 2.0,
                Some(r) if watching => bearing(&p, r),
                _ if v > 1.4 => p.vel.angle(),
                _ => atan2(0.0, -side(p.team)),
            };
            turn(&mut p, face, dt, if watching { 5.0 } else { 8.0 });
        }
        self.players[i] = p;
    }

    fn reach(&mut self, r: &mut Player, q: usize, reach: f32) {
        let d = &mut self.players[q];
        if r.hit != 0 || d.pos.dist(r.pos) > reach {
            return;
        }
        if d.st == St::Hop && d.t < t::HOP_FREE {
            if d.hit == 0 {
                d.hit = 1;
                let at = d.pos;
                self.emit(Ev::Whiff, q as i8, r.id as i8, Kind::None, 0, at);
            }
            return;
        }
        r.hit = 1;
        r.target = q as i8;
        let fresh = !d.touched;
        let a = V::from_angle(bearing(r, d));
        if r.st == St::Kick && d.st != St::Hold {
            d.set(St::Stumble, Kind::None);
            d.wind = 0.7;
            d.vel = a * 2.4;
        } else if d.st == St::Move {
            d.set(St::Stumble, Kind::None);
            d.wind = 0.3;
        }
        let at = (d.pos + r.pos) * 0.5;
        self.mark_touch(q);
        if fresh {
            r.boost = t::BOOST_TIME;
            self.slowmo(0.25, 0.16);
            self.emit(Ev::Touch, r.id as i8, q as i8, Kind::None, self.touches.len() as u8, at);
        }
    }
    fn mark_touch(&mut self, q: usize) {
        self.lobby = true;
        if !self.players[q].touched {
            self.players[q].touched = true;
            self.touches.push(q as u8);
        }
    }

    fn dodge(&mut self, r: &mut Player) {
        let kind = match self.threat() {
            Some(th) if matches!(th.kind, Kind::Ankle | Kind::Dive) => Kind::Jump,
            Some(_) => Kind::Duck,
            None if self.link_pairs().any(|(a, b)| seg_dist(r.pos, self.players[a].pos, self.players[b].pos).0 < 1.5) => Kind::Duck,
            None => Kind::Side,
        };
        let stick = r.input.stick;
        r.set(St::Dodge, kind);
        r.dir = if stick.len() < 0.3 { V::new(side(r.team), 0.0) } else { stick * (1.0 / stick.len()) };
        r.cool = t::DODGE_COOL / skill(r.stats.agi);
        self.emit(Ev::Dodge, r.id as i8, -1, kind, 0, r.pos);
    }

    fn tackle(&mut self, i: usize, ri: usize, dt: f32) {
        let mut p = self.players[i];
        let mut r = self.players[ri];
        let c = tackle_of(p.kind);
        if p.t < p.wind {
            let slow = p.vel * 0.2;
            drive(&mut p, slow, dt, 1.0);
            // Lead the raider a little. The aim locks just before the leap, which is what a late dodge beats.
            if p.t < p.wind - 0.05 {
                p.dir = (r.pos + r.vel * 0.14 - p.pos).unit_or(p.dir);
                let a = p.dir.angle();
                turn(&mut p, a, dt, 16.0);
            }
            self.players[i] = p;
            return;
        }
        p.vel = p.dir * c.speed;
        if p.hit == 0 && p.pos.dist(r.pos) < c.reach {
            if r.st == St::Dodge && r.t < t::DODGE_FREE {
                p.hit = 2;
                r.boost = t::BOOST_TIME;
                let perfect = r.t < t::DODGE_PERFECT;
                if perfect {
                    self.slowmo(0.3, 0.42);
                }
                self.emit(Ev::Evade, ri as i8, i as i8, r.kind, u8::from(perfect), r.pos);
            } else if p.kind == Kind::Push {
                self.mark_touch(i);
                p.touched = true;
                r.set(St::Stumble, Kind::Push);
                r.wind = 0.42;
                r.vel = V::new(r.vel.x * 0.3, crate::math::sign(r.pos.z) * 4.6 * skill(p.stats.str) / skill(r.stats.str));
                p.set(St::Stumble, Kind::Push);
                p.wind = 0.35;
                p.vel = p.vel * 0.3;
                self.emit(Ev::Shove, i as i8, ri as i8, Kind::Push, 0, r.pos);
                self.slowmo(0.3, 0.12);
            } else if r.st != St::Held || self.holders().count() < 5 {
                self.players[i] = p;
                return self.grab(i, ri, p.kind);
            }
        }
        if p.st == St::Tackle && p.t > p.wind + c.live {
            let kind = p.kind;
            if p.hit == 0 && r.st == St::Dodge {
                self.emit(Ev::Evade, ri as i8, i as i8, r.kind, 0, r.pos);
            }
            p.set(if matches!(kind, Kind::Dive | Kind::Ankle) { St::Down } else { St::Stumble }, kind);
            p.wind = c.miss;
        }
        self.players[i] = p;
        self.players[ri] = r;
    }

    fn grab(&mut self, i: usize, ri: usize, kind: Kind) {
        self.mark_touch(i);
        let r = self.players[ri];
        let first = r.st != St::Held;
        let open = match r.st {
            St::Kick | St::Stumble => 1.22,
            St::Tag => 1.1,
            _ => 1.0,
        };
        let p = &mut self.players[i];
        p.set(St::Hold, kind);
        p.grip = tackle_of(kind).hold * skill(p.stats.tkl) * open * if behind(&r, p) { 1.14 } else { 1.0 };
        p.ang = bearing(&r, p);
        p.target = ri as i8;
        let at = (p.pos + r.pos) * 0.5;
        if first {
            self.players[ri].set(St::Held, kind);
            self.players[ri].pressed = self.tick;
            self.hold_t = 0.0;
            self.tug = t::TUG_START - (open - 1.0) * 0.5 + (skill(r.stats.str) - 1.0) * 0.4;
            self.slowmo(0.22, 0.2);
        } else {
            self.tug -= 0.055;
        }
        let n = self.holders().count() as u8;
        self.emit(Ev::Grab, i as i8, ri as i8, kind, n, at);
    }

    /// Running into joined hands without ducking is a chain tackle.
    fn chains(&mut self) {
        let Some(r) = self.raider().copied() else { return };
        if matches!(r.st, St::Held | St::Stumble) {
            return;
        }
        let pairs: Vec<_> = self.link_pairs().collect();
        for (a, b) in pairs {
            let (d, u) = seg_dist(r.pos, self.players[a].pos, self.players[b].pos);
            if d > 0.3 || !(0.14..=0.86).contains(&u) || self.players[a].hit != 0 {
                continue;
            }
            if r.st == St::Dodge && r.t < t::DODGE_FREE {
                self.players[a].hit = 1;
                self.players[self.raider as usize].boost = t::BOOST_TIME;
                self.slowmo(0.32, 0.4);
                self.emit(Ev::Evade, r.id as i8, a as i8, Kind::Chain, 1, r.pos);
                continue;
            }
            self.grab(a, r.id as usize, Kind::Chain);
            return self.grab(b, r.id as usize, Kind::Chain);
        }
    }

    fn call_team(&mut self, i: usize, r: &Player) {
        let team = self.players[i].team;
        self.call_cool[team as usize] = t::CALL_COOL;
        let mut near: Vec<usize> = self.defenders().filter(|d| d.id as usize != i && d.robot() && d.st == St::Move).map(|d| d.id as usize).collect();
        near.sort_by(|&a, &b| self.players[a].pos.dist(r.pos).total_cmp(&self.players[b].pos.dist(r.pos)));
        for (n, &m) in near.iter().take(3).enumerate() {
            self.players[m].call = t::CALL_TIME + n as f32 * 0.12;
        }
        let at = self.players[i].pos;
        self.emit(Ev::Call, i as i8, -1, Kind::None, 0, at);
    }

    fn switch_man(&mut self, p: &mut Player, r: &Player) {
        let next = self.defenders().filter(|d| d.id != p.id && d.robot() && d.st != St::Down).min_by(|a, b| a.pos.dist(r.pos).total_cmp(&b.pos.dist(r.pos))).map(|d| d.id as usize);
        if let Some(q) = next {
            self.players[q].seat = core::mem::replace(&mut p.seat, -1);
            self.emit(Ev::Switch, q as i8, p.id as i8, Kind::None, 0, V::default());
        }
    }

    /// One number, the tug, moves between the pile (0) and freedom (1) while the raider drags everyone toward home.
    fn struggle(&mut self, dt: f32) {
        let ri = self.raider as usize;
        let mut r = self.players[ri];
        if r.st != St::Held {
            return;
        }
        let ids: Vec<usize> = self.holders().map(|p| p.id as usize).collect();
        self.hold_t += dt;
        let sum: f32 = ids.iter().map(|&i| self.players[i].grip * if self.players[i].kind == Kind::Chain { 0.85 } else { 1.0 }).sum();
        let power = if sum > 0.6 { 0.6 + (sum - 0.6) * 0.62 } else { sum };
        let strong = skill(r.stats.str);
        self.tug += (t::TUG_RAIDER * strong * (1.0 + 0.25 * self.chant) - power * 0.74) * t::TUG_RATE * dt;
        // Close to the line every raider finds something extra.
        let s = side(r.team);
        let urge = (1.6 - r.pos.x.abs()).clamp(0.0, 1.0);
        let v = t::DRAG * (0.18 + self.tug.clamp(0.0, 1.0)) * strong / (1.0 + 0.42 * (ids.len().max(1) - 1) as f32) * (1.0 + 0.4 * urge) * (self.hold_t / 0.35).min(1.0);
        let want = V::new(s, r.input.stick.z * 0.5).unit_or(V::default()) * v;
        r.vel = r.vel + (want - r.vel) * (dt * 7.0).min(1.0);
        r.pos = r.pos + r.vel * dt;
        r.pos.z = r.pos.z.clamp(-court::HALF_W - 0.9, court::HALF_W + 0.9);
        turn(&mut r, atan2(0.0, s), dt, 5.0);
        for (n, &i) in ids.iter().enumerate() {
            // Settle behind and beside the raider so the pile trails him.
            let h = &mut self.players[i];
            let place = wrap(atan2(0.0, -s) + [0.15, 1.25, -1.25, 0.72, -0.72][n % 5]);
            h.ang = wrap(h.ang + wrap(place - h.ang).clamp(-1.6 * dt, 1.6 * dt));
            let rad = if matches!(h.kind, Kind::Ankle | Kind::Dive) { 0.72 } else { 0.5 };
            let to = r.pos + V::from_angle(h.ang) * rad;
            let next = h.pos + (to - h.pos) * (dt * 14.0).min(1.0);
            h.vel = (next - h.pos) * (1.0 / dt);
            h.pos = next;
            let a = bearing(h, &r);
            turn(h, a, dt, 14.0);
        }
        if self.tug >= 1.0 && self.hold_t > 0.5 {
            for &i in &ids {
                let h = &mut self.players[i];
                h.vel = V::from_angle(bearing(&r, h)) * 2.2;
                h.set(St::Down, Kind::Torn);
                h.wind = 1.05;
            }
            r.set(St::Move, Kind::None);
            r.boost = t::BOOST_TIME;
            r.cool = 0.0;
            self.slowmo(0.35, 0.3);
            self.emit(Ev::Break, ri as i8, -1, Kind::None, ids.len() as u8, r.pos);
        }
        self.players[ri] = r;
    }

    /// Bodies are solid. Weight and a planted stance decide who gives way.
    fn bodies(&mut self, live: bool) {
        let heavy = |p: &Player| skill(p.stats.str) * if p.vel.len() < 0.4 { 1.5 } else { 1.0 } * if p.st == St::Down { 0.5 } else { 1.0 };
        let air = |p: &Player| p.st == St::Dodge && p.t < t::DODGE_FREE;
        for _ in 0..2 {
            for i in 0..13 {
                for j in i + 1..14 {
                    let (a, b) = (self.players[i], self.players[j]);
                    let v = b.pos - a.pos;
                    let d = v.len();
                    if !(1e-6..t::BODY * 2.0).contains(&d) {
                        continue;
                    }
                    let gripped = |p: &Player| matches!(p.st, St::Hold | St::Held);
                    if live && ((gripped(&a) && gripped(&b)) || air(&a) || air(&b)) {
                        continue;
                    }
                    let (wa, wb) = (heavy(&a), heavy(&b));
                    let n = v * (1.0 / d);
                    let push = (t::BODY * 2.0 - d) * 0.5;
                    let (sa, sb) = (wb / (wa + wb), wa / (wa + wb));
                    let close = ((b.vel - a.vel).dot(n) * 0.9).min(0.0);
                    let pa = &mut self.players[i];
                    pa.pos = pa.pos - n * (push * sa);
                    pa.vel = pa.vel + n * (close * sa);
                    let pb = &mut self.players[j];
                    pb.pos = pb.pos + n * (push * sb);
                    pb.vel = pb.vel - n * (close * sb);
                }
            }
        }
    }
}

pub fn tackle_kind(p: &Player, r: &Player) -> Kind {
    let d = p.pos.dist(r.pos);
    if r.pos.z.abs() > court::HALF_W - 1.05 && d < 1.7 && p.pos.z.abs() < r.pos.z.abs() {
        Kind::Push
    } else if d > t::CLOSE_RANGE {
        Kind::Dive
    } else if behind(r, p) {
        Kind::Waist
    } else if p.form % 2 == 1 {
        Kind::Thigh
    } else {
        Kind::Ankle
    }
}
