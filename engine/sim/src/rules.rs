//! Pro Kabaddi rules: who is out, who comes back, what it scores and who raids next.
use crate::math::{V, sign};
use crate::state::*;
use crate::tuning::{self as t, DT, court};

impl Match {
    pub fn new(cfg: Config, seats: &[Seat]) -> Match {
        let mut m = Match {
            cfg,
            seed: cfg.seed,
            tick: 0,
            phase: Phase::Intro,
            pt: 0.0,
            half: 1,
            raid: 0,
            score: [0; 2],
            empty: [0; 2],
            att: cfg.first & 1,
            raider: -1,
            left: cfg.raid_time,
            baulk: false,
            bonus: false,
            touches: Vec::with_capacity(7),
            lobby: false,
            do_or_die: false,
            start_def: 7,
            tug: 0.5,
            hold_t: 0.0,
            slow: 1.0,
            slow_t: 0.0,
            turn: [0; 2],
            golden: 0,
            order: 1,
            call_cool: [0.0; 2],
            chant: 0.0,
            winner: -1,
            res: Outcome { team: -1, star: -1, loser: -1, all_out: -1, ..Default::default() },
            stats: Default::default(),
            seats: seats.to_vec(),
            players: [Player::default(); 14],
            events: Vec::with_capacity(EVENTS),
            event_id: 0,
        };
        for i in 0..14u8 {
            let (team, slot) = (i / 7, i % 7);
            m.players[i as usize] = Player {
                id: i,
                team,
                slot,
                stats: cfg.stats[i as usize],
                seat: -1,
                target: -1,
                out: slot >= cfg.on[team as usize],
                order: u32::MAX,
                yaw: if team == 0 { 0.0 } else { crate::math::PI },
                input: Input { aim: -1, ..Default::default() },
                mind: Mind { seen: -1, mark: -1, ..Default::default() },
                ..Default::default()
            };
        }
        m.form();
        for i in 0..14 {
            m.players[i].pos = m.home(i);
        }
        m
    }

    fn form(&mut self) {
        for team in 0..2 {
            for (n, p) in self.players.iter_mut().filter(|p| p.team == team && !p.out).enumerate() {
                p.form = n as u8;
            }
        }
    }

    /// Where a player stands before the whistle.
    pub fn home(&self, i: usize) -> V {
        let p = &self.players[i];
        let s = side(p.team);
        if p.out {
            let q = self.players.iter().filter(|o| o.team == p.team && o.out && (o.order, o.id) < (p.order, p.id)).count();
            return V::new(s * (1.7 + q as f32 * 0.85), -5.8);
        }
        if p.id as i8 == self.raider {
            return V::new(s * 0.75, 0.0);
        }
        let (d, z) = t::formation(self.count(p.team), p.form as usize);
        V::new(s * d, z)
    }

    /// People come and go during a match. Their player goes back to the robots, or a robot becomes theirs.
    pub fn set_seats(&mut self, seats: &[Seat]) {
        self.seats = seats.to_vec();
        for p in &mut self.players {
            if p.seat >= 0 && !seats.iter().any(|s| s.id as i8 == p.seat && s.team == p.team) {
                p.seat = -1;
                p.input = Input { aim: -1, ..Default::default() };
            }
        }
        if !matches!(self.phase, Phase::Raid | Phase::Set) {
            return;
        }
        for s in seats {
            if self.seat_player(s.id).is_some() {
                continue;
            }
            let raider = self.raider;
            let att = self.att;
            let free = self.players.iter_mut().find(|p| p.team == s.team && !p.out && p.robot() && (s.team != att || p.id as i8 == raider));
            if let Some(p) = free {
                p.seat = s.id as i8;
            }
        }
    }

    fn assign(&mut self, raider_seat: Option<u8>) {
        for p in &mut self.players {
            p.seat = -1;
            p.input = Input { aim: -1, ..Default::default() };
        }
        if let (Some(id), Ok(r)) = (raider_seat, usize::try_from(self.raider)) {
            self.players[r].seat = id as i8;
        }
        let team = 1 - self.att;
        for s in self.seats.clone().iter().filter(|s| s.team == team) {
            let best = (0..14)
                .filter(|&i| self.players[i].team == team && !self.players[i].out && self.players[i].robot())
                .min_by_key(|&i| (self.players[i].slot != s.slot, (self.home(i).z.abs() * 100.0) as i32));
            if let Some(i) = best {
                self.players[i].seat = s.id as i8;
            }
        }
    }

    fn start_set(&mut self) {
        self.phase = Phase::Set;
        self.pt = 0.0;
        self.left = self.cfg.raid_time;
        (self.baulk, self.bonus, self.lobby) = (false, false, false);
        self.touches.clear();
        (self.tug, self.hold_t, self.slow, self.slow_t, self.chant) = (0.5, 0.0, 1.0, 0.0, 0.0);
        self.att = match self.cfg.drill {
            Drill::Raid => 0,
            Drill::Defend => 1,
            Drill::None if self.golden > 0 => (self.cfg.first + self.golden - 1) % 2,
            Drill::None => (self.cfg.first + self.raid + self.half - 1) % 2,
        };
        self.form();
        let att = self.att;
        let turn = self.turn[att as usize] as usize;
        self.turn[att as usize] = self.turn[att as usize].wrapping_add(1);
        let people: Vec<Seat> = self.seats.iter().filter(|s| s.team == att).copied().collect();
        let seat = (!people.is_empty()).then(|| people[turn % people.len()]);
        // The best raiders come round more often, as on a real team sheet.
        let mut ranked: Vec<&Player> = self.on_court(att).collect();
        ranked.sort_by_key(|p| core::cmp::Reverse(u32::from(p.stats.spd) + u32::from(p.stats.rch) + u32::from(p.stats.agi)));
        let star = seat.and_then(|s| ranked.iter().find(|p| p.slot == s.slot).map(|p| p.id));
        self.raider = star.unwrap_or(ranked[[0, 1, 0, 2][turn % 4] % ranked.len()].id) as i8;
        self.assign(seat.map(|s| s.id));
        self.start_def = self.count(1 - att) as u8;
        self.do_or_die = self.empty[att as usize] >= 2 && self.golden == 0 && self.cfg.drill == Drill::None;
        for p in &mut self.players {
            p.set(St::Move, Kind::None);
            (p.touched, p.grip, p.call, p.boost, p.cool, p.pressed) = (false, 0.0, 0.0, 0.0, 0.0, 0);
            p.mind = Mind { seen: -1, mark: -1, ..Default::default() };
        }
        self.emit(Ev::Set, self.raider, -1, Kind::None, u8::from(self.do_or_die), V::default());
    }

    pub fn slowmo(&mut self, scale: f32, time: f32) {
        if scale <= self.slow {
            (self.slow, self.slow_t) = (scale, time);
        }
    }

    /// One sixtieth of a second. `inputs[seat]` is that person's input. Pass `robots: false` when only predicting.
    pub fn step(&mut self, inputs: &[Input; SEATS], robots: bool) {
        self.tick += 1;
        if self.slow_t > 0.0 {
            self.slow_t -= DT;
            if self.slow_t <= 0.0 {
                (self.slow, self.slow_t) = (1.0, 0.0);
            }
        }
        let dt = DT * self.slow;
        self.pt += dt;
        for p in &mut self.players {
            if let Some(i) = usize::try_from(p.seat).ok().and_then(|s| inputs.get(s)) {
                p.input = Input { stick: i.stick.capped(1.0), ..*i };
            }
        }
        if robots {
            self.think(dt);
        }
        for s in &self.seats {
            if s.team == self.att && self.seat_player(s.id).is_none() && inputs.get(s.id as usize).is_some_and(|i| i.press != 0) {
                self.chant = (self.chant + 0.09).min(1.0);
            }
        }
        self.chant = (self.chant - dt * 0.16).max(0.0);
        for c in &mut self.call_cool {
            *c = (*c - dt).max(0.0);
        }
        match self.phase {
            Phase::Intro if self.pt > t::INTRO_TIME => self.start_set(),
            Phase::Set if self.pt > t::SET_TIME => {
                self.phase = Phase::Raid;
                self.pt = 0.0;
                self.emit(Ev::Whistle, self.raider, -1, Kind::None, 0, V::default());
            }
            Phase::Result if self.pt > if self.res.big == Big::None { t::RESULT_TIME } else { t::BIG_RESULT_TIME } => self.next_raid(),
            Phase::Half if self.pt > t::HALF_TIME => {
                (self.half, self.raid, self.empty) = (2, 0, [0; 2]);
                self.start_set();
            }
            _ => {}
        }
        self.play(dt);
        if self.phase == Phase::Raid {
            self.judge(dt);
        }
    }

    fn next_raid(&mut self) {
        self.raid += 1;
        let top = self.score[0].max(self.score[1]);
        if self.golden > 0 {
            if self.golden.is_multiple_of(2) && (self.score[0] != self.score[1] || self.golden >= 12) {
                return self.finish();
            }
            self.golden += 1;
            return self.start_set();
        }
        if self.cfg.target > 0 && top >= self.cfg.target {
            return self.finish();
        }
        if self.cfg.drill != Drill::None || self.raid < self.cfg.per_half * 2 {
            return self.start_set();
        }
        if self.half == 1 {
            (self.phase, self.pt) = (Phase::Half, 0.0);
            return self.emit(Ev::Half, -1, -1, Kind::None, 0, V::default());
        }
        if self.score[0] == self.score[1] && self.cfg.golden {
            self.golden = 1;
            for p in &mut self.players {
                p.out = p.slot >= self.cfg.on[p.team as usize];
            }
            self.emit(Ev::Golden, -1, -1, Kind::None, 0, V::default());
            return self.start_set();
        }
        self.finish();
    }

    fn finish(&mut self) {
        (self.phase, self.pt, self.raider) = (Phase::Over, 0.0, -1);
        for p in &mut self.players {
            p.seat = -1;
        }
        self.winner = match self.score[0].cmp(&self.score[1]) {
            core::cmp::Ordering::Greater => 0,
            core::cmp::Ordering::Less => 1,
            core::cmp::Ordering::Equal => -1,
        };
        self.emit(Ev::Over, self.winner, -1, Kind::None, 0, V::default());
    }

    fn judge(&mut self, dt: f32) {
        let Some(r) = self.raider().copied() else { return };
        let depth = -side(r.team) * r.pos.x;
        self.left = (self.left - dt).max(0.0);
        if !self.baulk && depth > court::BAULK {
            self.baulk = true;
            self.emit(Ev::Baulk, r.id as i8, -1, Kind::None, 0, r.pos);
        }
        if !self.bonus && self.start_def >= 6 && depth > court::BONUS + 0.05 && self.touches.is_empty() && r.st != St::Held {
            self.bonus = true;
            self.emit(Ev::Bonus, r.id as i8, -1, Kind::None, 0, r.pos);
        }
        let edge = court::HALF_W + if self.lobby { court::LOBBY } else { 0.0 };
        if r.st == St::Held {
            if depth < t::REACH_LINE {
                self.end_raid(How::Home, true);
            } else if self.tug <= 0.0 || self.hold_t > t::HOLD_MAX || self.left <= 0.0 {
                self.end_raid(How::Tackled, false);
            }
        } else if r.pos.z.abs() > edge || depth > court::HALF_L {
            self.end_raid(How::Out, false);
        } else if depth <= 0.02 {
            self.end_raid(How::Home, false);
        } else if self.left <= 0.0 {
            self.end_raid(How::Time, false);
        }
    }

    fn revive(&mut self, team: u8, n: usize) {
        for _ in 0..n {
            let on = self.cfg.on[team as usize];
            let next = self.players.iter_mut().filter(|p| p.team == team && p.out && p.slot < on).min_by_key(|p| p.order);
            if let Some(p) = next {
                p.out = false;
            }
        }
    }
    fn bench(&mut self, i: usize) {
        self.players[i].out = true;
        self.players[i].order = self.order;
        self.order += 1;
    }

    fn end_raid(&mut self, how: How, dragged: bool) {
        let r = self.raider as usize;
        let (a, d) = (self.att as usize, 1 - self.att as usize);
        let n = self.touches.len() as u8;
        let mut res = Outcome { how, team: -1, touches: n, bonus: self.bonus, star: -1, loser: -1, dragged, all_out: -1, ..Default::default() };
        self.stats[a].raids += 1;
        self.stats[a].bonus += u8::from(self.bonus);
        res.pts[a] = u8::from(self.bonus);
        if how == How::Home {
            res.pts[a] += n;
            res.star = r as i8;
            for id in self.touches.clone() {
                self.bench(id as usize);
            }
            self.revive(a as u8, n as usize);
            self.stats[a].touch += n;
        }
        if how == How::Home && res.pts[a] > 0 {
            res.team = a as i8;
            self.empty[a] = 0;
            self.stats[a].success += 1;
            if res.pts[a] >= 3 {
                res.big = Big::SuperRaid;
                self.stats[a].super_raid += 1;
            }
        } else if how == How::Home && !self.do_or_die {
            res.how = How::Empty;
            res.star = -1;
            self.empty[a] += 1;
        } else {
            let great = how == How::Tackled && self.start_def <= 3;
            if how == How::Home {
                res.how = How::DoOrDie;
            }
            res.team = d as i8;
            res.pts[d] = 1 + u8::from(great);
            res.loser = r as i8;
            res.star = -1;
            self.empty[a] = 0;
            self.bench(r);
            self.revive(d as u8, 1);
            if how == How::Tackled {
                self.stats[d].tackle += 1;
                res.star = self.holders().next().map_or(-1, |p| p.id as i8);
                if great {
                    res.big = Big::SuperTackle;
                    self.stats[d].super_tackle += 1;
                }
            }
        }
        for team in 0..2u8 {
            if self.count(team) == 0 {
                let w = 1 - team as usize;
                res.pts[w] += 2;
                res.big = Big::AllOut;
                res.all_out = team as i8;
                self.stats[w].all_out += 1;
                let on = self.cfg.on[team as usize] as usize;
                self.revive(team, on);
            }
        }
        self.score[0] = self.score[0].saturating_add(res.pts[0]);
        self.score[1] = self.score[1].saturating_add(res.pts[1]);
        self.res = res;
        (self.phase, self.pt) = (Phase::Result, 0.0);
        self.slowmo(0.3, if res.how == How::Empty { 0.05 } else { 0.5 });
        let p = &mut self.players[r];
        if p.st != St::Held {
            p.set(if how == How::Home { St::Move } else { St::Down }, Kind::End);
            p.wind = 1.0;
        }
        let at = p.pos;
        self.emit(Ev::Result, r as i8, res.star, Kind::None, res.pts[0].max(res.pts[1]), at);
    }

    pub(crate) fn fence(&mut self) {
        let w = court::HALF_W + if self.lobby { court::LOBBY } else { 0.0 } - 0.12;
        let must_enter = !self.baulk && self.touches.is_empty();
        for p in self.players.iter_mut().filter(|p| !p.out) {
            let s = side(p.team);
            if p.id as i8 == self.raider {
                if matches!(p.st, St::Stumble | St::Held) {
                    continue; // shoved or dragged: now the lines count
                }
                if p.pos.z.abs() > w {
                    p.pos.z = sign(p.pos.z) * w;
                    p.vel.z = 0.0;
                }
                let depth = -s * p.pos.x;
                let nearest = if must_enter { 0.35 } else { -1.0 };
                let kept = depth.clamp(nearest, court::HALF_L - 0.15);
                if kept != depth {
                    p.pos.x = -s * kept;
                    p.vel.x = 0.0;
                }
            } else if p.team != self.att {
                p.pos.z = p.pos.z.clamp(-w, w);
                p.pos.x = s * (p.pos.x * s).clamp(0.12, court::HALF_L - 0.12);
            }
        }
    }
}
