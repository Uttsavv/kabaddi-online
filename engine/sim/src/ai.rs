//! Robot players. They press the same stick and buttons a person does, react after a delay, and never see an input
//! before it shows on court.
use crate::math::{V, sign, sin};
use crate::play::{behind, tackle_kind, tackle_of};
use crate::state::*;
use crate::tuning::{self as t, LEVELS, Level, court};

fn go(p: &mut Player, to: V, gain: f32, max: f32) {
    let d = to - p.pos;
    p.input.stick = if d.len() < 0.05 { V::default() } else { d.unit_or(V::default()) * (d.len() * gain).min(max) };
}

impl Match {
    pub(crate) fn think(&mut self, dt: f32) {
        if self.phase != Phase::Raid {
            return;
        }
        for i in 0..14 {
            let p = self.players[i];
            if p.out || !p.robot() {
                continue;
            }
            let level = &LEVELS[self.cfg.level[p.team as usize] as usize];
            if p.id as i8 == self.raider {
                self.think_raider(i, level, dt);
            } else if p.team != self.att {
                self.think_defender(i, level, dt);
            }
        }
    }

    fn think_raider(&mut self, i: usize, l: &Level, dt: f32) {
        let mut p = self.players[i];
        self.plan_raid(&mut p, l, dt);
        self.players[i] = p;
    }

    fn plan_raid(&mut self, r: &mut Player, l: &Level, dt: f32) {
        let s = side(r.team);
        let depth = -s * r.pos.x;
        r.input.press = 0;
        r.input.aim = -1;
        r.mind.t += dt;
        if r.st == St::Held {
            r.input.stick = V::new(s, 0.0);
            if self.rnd() < l.mash * dt {
                r.input.press = btn::A;
            }
            return;
        }
        // Read a tackle once, after a reaction delay, and dodge it or not.
        match self.threat() {
            Some(th) => {
                if r.mind.seen != th.by as i8 {
                    r.mind.seen = th.by as i8;
                    r.mind.seen_at = 0.0;
                    r.mind.go = self.rnd() < l.dodge;
                }
                r.mind.seen_at += dt;
                if r.mind.go && r.mind.seen_at > l.react && th.eta < 0.2 && r.cool <= 0.0 && matches!(r.st, St::Move) {
                    let away = sign(r.pos.z - self.players[th.by].pos.z);
                    r.input.press = btn::C;
                    r.input.stick = V::new(s * 0.8, away * 0.6);
                    r.mind.go = false;
                    return;
                }
            }
            None => r.mind.seen = -1,
        }
        if r.mind.mode == Mode::Fresh {
            r.mind.mode = Mode::Enter;
            r.mind.tz = (self.rnd() - 0.5) * 4.6;
            r.mind.wants_bonus = self.start_def >= 6 && self.rnd() < 0.2;
            r.mind.stay = 9.0 + self.rnd() * 9.0;
        }
        // He sees a man running at him and sometimes goes early.
        let rush = self.nearest_defender(r.pos).is_some_and(|n| {
            let to = r.pos - n.pos;
            n.st == St::Move && to.len() < 1.55 && (n.vel - r.vel).dot(to.unit_or(V::default())) > 1.2
        });
        if rush && r.st == St::Move && r.cool <= 0.0 && self.rnd() < 9.0 * l.dodge * l.dodge * dt {
            r.input.press = btn::C;
            r.input.stick = V::new(s * 0.7, sign(r.input.stick.z) * 0.7);
            return;
        }
        let near = self.nearest_defender(r.pos).map(|n| n.pos.dist(r.pos)).unwrap_or(9.0);
        let around = self.defenders().filter(|d| d.pos.dist(r.pos) < 2.3 && d.st != St::Down).count();
        let used = self.cfg.raid_time - self.left;
        let got = self.touches.len();
        let greedy = got == 1 && around < 2 && near < 2.2;
        if (got > 0 && (!greedy || self.rnd() < 4.0 * dt)) || (self.bonus && got == 0 && r.mind.wants_bonus) {
            r.mind.mode = Mode::Home;
        }
        if !self.do_or_die && ((self.baulk && got == 0 && used > r.mind.stay) || self.left < 2.8) {
            r.mind.mode = Mode::Home;
        }
        // Anyone who steps in close gets a hand, and the raider keeps an arm's length from the rest.
        let bold = self.nearest_defender(r.pos).copied().filter(|n| near < 1.9 && got == 0 && n.st == St::Move);
        match r.mind.mode {
            Mode::Home => {
                let open = (r.pos.z + r.pos.z.clamp(-1.0, 1.0) * 0.3).clamp(-3.5, 3.5);
                go(r, V::new(s * 1.2, open), 3.0, 1.0);
            }
            Mode::Fresh | Mode::Enter => {
                go(r, V::new(-s * 3.4, r.mind.tz * 0.8), 2.0, 0.7);
                if depth > 3.1 {
                    r.mind.mode = Mode::Probe;
                    r.mind.t = 0.0;
                    r.mind.wait = 1.6 + self.rnd() * 3.2;
                }
            }
            Mode::Probe if r.mind.wants_bonus && !self.bonus && r.mind.t > r.mind.wait * 0.7 => {
                go(r, V::new(-s * (court::BONUS + 0.1), r.mind.tz * 1.2), 2.6, 1.0);
                if near < 1.1 {
                    r.mind.wants_bonus = false;
                }
            }
            // Prowl in front of the line, then go for whoever is most alone.
            Mode::Probe => {
                let sway = sin(r.mind.t * 2.2 + f32::from(r.id)) * 1.0 + r.mind.tz * 0.7;
                let creep = 3.55 + 0.4 * sin(r.mind.t * 3.1);
                go(r, V::new(-s * creep, sway.clamp(-3.0, 3.0)), 2.2, 0.8);
                if let Some(n) = bold {
                    let away = (r.pos - n.pos).unit_or(V::new(s, 0.0));
                    r.input.stick = (r.input.stick * 0.4 + away * (2.2 * l.dodge * (1.9 - near) + 0.2)).capped(1.0);
                    if near < t::TAG.reach && self.rnd() < 8.0 * l.dodge * dt {
                        (r.input.press, r.input.aim) = (btn::A, n.id as i8);
                    }
                }
                if r.mind.t > r.mind.wait {
                    r.mind.mark = self.lonely(r);
                    r.mind.mode = Mode::Strike;
                    r.mind.t = 0.0;
                }
            }
            Mode::Strike => {
                let mark = usize::try_from(r.mind.mark).ok().map(|m| self.players[m]).filter(|m| !m.out);
                match mark {
                    Some(m) if r.mind.t < 1.0 && !(around > 2 && got == 0 && r.mind.t > 0.4) => {
                        go(r, V::new(-s * (-s * m.pos.x).min(4.65), m.pos.z), 3.0, 1.0);
                        r.input.aim = m.id as i8;
                        let d = m.pos.dist(r.pos);
                        if d < t::TAG.reach * 0.98 && self.rnd() < 9.0 * dt {
                            r.input.press = btn::A;
                        } else if d < t::KICK.reach * 0.95 && d > 1.3 && self.rnd() < 4.0 * dt {
                            r.input.press = btn::B;
                        }
                    }
                    _ => {
                        r.mind.mode = Mode::Probe;
                        r.mind.t = 0.0;
                        r.mind.wait = 0.9 + self.rnd() * 2.0;
                        r.mind.tz = (self.rnd() - 0.5) * 5.0;
                    }
                }
            }
        }
    }

    fn lonely(&mut self, r: &Player) -> i8 {
        let ds: Vec<Player> = self.defenders().copied().collect();
        let mut best = (f32::MAX, -1);
        for d in &ds {
            let mate = ds.iter().filter(|o| o.id != d.id).map(|o| o.pos.dist(d.pos)).fold(9.0, f32::min);
            let score = r.pos.dist(d.pos) - mate * 0.5 + if d.touched { 3.0 } else { 0.0 } + self.rnd() * 0.6;
            if score < best.0 {
                best = (score, d.id as i8);
            }
        }
        best.1
    }

    fn think_defender(&mut self, i: usize, l: &Level, dt: f32) {
        let mut p = self.players[i];
        p.input.press = 0;
        self.plan_defence(&mut p, l, dt);
        self.players[i] = p;
    }

    fn plan_defence(&mut self, p: &mut Player, l: &Level, dt: f32) {
        let Some(r) = self.raider().copied() else { return };
        if p.st == St::Hold {
            if self.rnd() < l.mash * dt {
                p.input.press = btn::A;
            }
            return;
        }
        if p.st != St::Move {
            return;
        }
        let s = side(p.team);
        let d = p.pos.dist(r.pos);
        let depth = s * r.pos.x;
        let got = !self.touches.is_empty();
        let swinging = matches!(r.st, St::Tag | St::Kick);
        if swinging && r.target == p.id as i8 {
            if !p.mind.go {
                p.mind.go = true;
                if self.rnd() < l.hop {
                    p.input.press = btn::C;
                }
            }
        } else {
            p.mind.go = false;
        }
        let closer = |m: &Match, free: bool| m.defenders().filter(|q| q.id != p.id && (!free || q.st == St::Move) && (q.pos.dist(r.pos), q.id) < (d, p.id)).count();
        if r.st == St::Held {
            // Join from behind and the sides, never more than four on the pile.
            let (n, rank) = (self.holders().count(), closer(self, true));
            if n + rank < 4 && l.nerve > 0.0 {
                go(p, r.pos + r.vel * 0.12, 4.0, 1.0);
                if d < 1.35 && self.hold_t > l.react + 0.12 + rank as f32 * 0.18 {
                    p.input.press = btn::A;
                }
            } else {
                go(p, V::new(r.pos.x + s * 0.4, r.pos.z + sign(p.pos.z - r.pos.z) * 1.7), 2.0, 0.8);
            }
            return;
        }
        if l.nerve > 0.0 && (got || p.call > 0.0) {
            // Cut him off on the way home rather than running at his back.
            let lead = (d / 5.2).clamp(0.0, 0.55);
            if closer(self, true) < 3 || p.touched || p.call > 0.0 {
                go(p, r.pos + r.vel * lead - V::new(s * 0.25, 0.0), 4.0, 1.0);
            } else {
                go(p, V::new(s * (depth - 1.4).clamp(0.8, 5.0), r.pos.z + sign(p.pos.z - r.pos.z) * 1.6), 3.0, 1.0);
            }
        } else {
            // Hold the arc: slide with the raider, give ground in front of him, let the far side creep up to shut the way home.
            let (fx, fz) = t::formation(self.count(p.team), p.form as usize);
            let off = fz + r.pos.z * 0.34;
            let gap = (off - r.pos.z).abs();
            let wing = ((gap - 1.8) * 0.42).clamp(0.0, 1.5) * ((depth - 2.6) / 1.4).clamp(0.0, 1.0);
            let mut x = fx - wing + (depth - 3.6).clamp(-0.6, 1.2) * 0.35;
            if gap < 1.5 {
                x = x.max(depth + 2.0);
            }
            go(p, V::new(s * x.clamp(2.4, 6.2), off.clamp(-3.75, 3.75)), 2.4, 0.9);
            if d < 1.8 && r.st == St::Move {
                let a = (p.pos - r.pos).unit_or(V::new(s, 0.0));
                p.input.stick = p.input.stick + V::new(a.x * 1.1, a.z * 0.7);
            }
        }
        // Is this the moment? An overreach, a turned back, a deep raider and nothing left to lose all say go.
        if d > t::TACKLE_RANGE {
            p.mind.t = 0.0;
            return;
        }
        p.mind.t += dt;
        if p.mind.t < l.react || !self.can_land(p, &r, l) {
            return;
        }
        let mut want: f32 = 0.04 + (depth - 3.9).clamp(0.0, 1.6) * 0.9;
        if swinging {
            want += if r.t > t::TAG.live { 1.5 } else { 0.3 };
        }
        if r.st == St::Stumble {
            want += 1.2;
        }
        if behind(&r, p) {
            want += 1.4;
        }
        if got {
            want += if p.touched { 3.6 } else { 2.2 };
        }
        if p.call > 0.0 && p.call < t::CALL_TIME - 0.35 {
            want += 6.0;
        }
        if self.do_or_die {
            want += 0.2;
        }
        // A hold from close up is worth more than a leap, so step in while his mind is elsewhere.
        if want > 1.0 && d > t::CLOSE_RANGE {
            go(p, r.pos + r.vel * 0.15, 5.0, 1.0);
        }
        want *= l.nerve * if d < t::CLOSE_RANGE { 2.0 } else { 0.4 };
        if r.st == St::Dodge {
            want *= 0.35;
        }
        if self.defenders().filter(|q| q.st == St::Tackle).count() >= l.commit + usize::from(got) {
            want *= 0.1;
        }
        if self.rnd() < want * dt * 1.4 {
            p.input.press = btn::A;
        }
    }

    /// Would the leap reach where the raider is heading?
    fn can_land(&self, p: &Player, r: &Player, l: &Level) -> bool {
        let c = tackle_of(tackle_kind(p, r));
        let wind = c.wind + l.tell;
        (0..=4).any(|n| {
            let fly = c.live * n as f32 / 4.0;
            let at = r.pos + r.vel * (wind + fly);
            at.dist(p.pos) < c.speed * fly + c.reach
        })
    }
}
