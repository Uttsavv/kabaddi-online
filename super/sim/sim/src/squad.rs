use crate::kinds::*;
use crate::math::*;
use crate::tune::{Level, T, TICK, shared};
use crate::world::*;

impl World {
    pub(crate) fn level(&self) -> &'static Level {
        shared().level(self.config.difficulty)
    }

    /// What the defence believes is true now: an old look, carried forward as well as they can.
    fn reckon(&self, level: &Level) -> Glimpse {
        let mut g = *self.glimpse(level.reaction_ticks);
        g.pos += g.vel * (level.reaction_ticks as f32 * TICK * level.lead * 0.7);
        g
    }

    pub(crate) fn who(&self, role: Role) -> Option<usize> {
        self.defenders().find(|&i| self.p[i].active() && self.p[i].role == role)
    }

    fn corner(&self, side: f32) -> Option<usize> {
        self.who(if side > 0.0 { Role::CornerL } else { Role::CornerR })
    }

    /// The man beside a corner: his in, or whoever stands there when the in is out.
    fn neighbour(&self, side: f32) -> Option<usize> {
        let (inner, cover) = if side > 0.0 { (Role::InL, Role::CoverL) } else { (Role::InR, Role::CoverR) };
        self.who(inner).or_else(|| self.who(cover))
    }

    /// Whom the bait hides: the cover on that side, or the nearest thing to one.
    fn trapper(&self, side: f32) -> Option<usize> {
        let (inner, cover) = if side > 0.0 { (Role::InL, Role::CoverL) } else { (Role::InR, Role::CoverR) };
        self.who(cover).or_else(|| self.who(Role::Centre)).or_else(|| self.who(inner))
    }

    /// The two pairs who hold hands.
    pub(crate) fn chains(&self) -> [Option<(usize, usize)>; 2] {
        [1.0, -1.0].map(|side| {
            let pair = self.corner(side).zip(self.neighbour(side))?;
            let ready = |i: usize| {
                let p = &self.p[i];
                match p.act {
                    Act::Move | Act::Ready => p.human || p.brain.job != Job::Go || p.brain.kind == TackleKind::Block,
                    Act::Windup | Act::Tackle => p.tackle == TackleKind::Block,
                    _ => false,
                }
            };
            (ready(pair.0) && ready(pair.1)).then_some(pair)
        })
    }

    /// The chain on that side when it is free to swing: nobody drags a person along by the hand.
    fn swing(&self, side: f32) -> Option<(usize, usize)> {
        self.chains()[(side < 0.0) as usize].filter(|&(a, b)| !self.p[a].human && !self.p[b].human)
    }

    /// Where a role stands when the shape has moved to face a raider at `a`. Anchored to the court: it slides and gives ground but never wraps round him.
    pub(crate) fn place(&self, role: Role, a: V2) -> V2 {
        let men = self.active();
        let side = role.side();
        let near = side * a.z > 0.3;
        let (x, z, slide) = match role {
            Role::CornerL | Role::CornerR if men <= 3 => (6.5, 2.2, 0.55),
            Role::CornerL | Role::CornerR => (7.0, 4.3, if near { 0.06 } else { 0.2 }),
            Role::InL | Role::InR => (6.8, 2.95, if near { 0.12 } else { 0.24 }),
            Role::CoverL | Role::CoverR if men <= 4 => (6.2, 1.7, 0.3),
            Role::CoverL | Role::CoverR => (5.95, 1.6, 0.32),
            Role::Centre if men <= 5 => (6.1, 0.0, 0.4),
            Role::Centre => (7.25, 0.0, 0.35),
        };
        let z = side * z + a.z * slide;
        let deep = ramp(a.x, 3.0, 6.4);
        let beside = 1.0 - ramp((z - a.z).abs(), 1.2, 4.5);
        // The men in front of him give ground, the far side comes up level to close the way home.
        let x = x + deep * (0.9 * beside - 2.6 * (1.0 - beside));
        let line = self.side_line() - 0.45;
        v2(x.clamp(1.0, T.court.half_length - 0.35), z.clamp(-line, line))
    }

    fn going(&self) -> usize {
        self.defenders()
            .filter(|&i| self.p[i].active() && (self.p[i].brain.job == Job::Go && self.p[i].act == Act::Move || matches!(self.p[i].act, Act::Windup | Act::Tackle)))
            .count()
    }

    /// The best placed free man to punish a mistake.
    fn best_man(&self, at: V2, within: f32) -> Option<usize> {
        let cost = |i: usize| {
            let p = &self.p[i];
            let gap = p.pos - at;
            let inside = gap.z * at.z.signum() < 0.0;
            gap.len() - if p.role.inner() || p.role.corner() { 0.0 } else { 0.5 } - if inside { 0.3 } else { 0.0 }
        };
        self.defenders().filter(|&i| self.free_to_go(i) && (self.p[i].pos - at).len() < within).min_by(|&a, &b| cost(a).total_cmp(&cost(b)))
    }
}

impl Sim {
    pub(crate) fn squad_think(&mut self, dt: f32) {
        if self.phase != Phase::Raid {
            return;
        }
        let level = self.level();
        let g = self.reckon(level);
        self.watch_him(&g, dt);
        for i in self.defenders() {
            let post = self.place(self.p[i].role, self.squad.anchor);
            let p = &mut self.p[i];
            p.brain.post = post;
            p.brain.haste = 2.7;
            p.baiting = false;
            if p.brain.job != Job::Go {
                p.brain.job = Job::Shape;
            }
        }
        if self.guided() {
            self.lesson_think();
            return;
        }
        self.follow_lead();
        if self.r().act == Act::Struggle {
            self.pile_in(level, dt);
            return;
        }
        let owed = self.stake() > 0;
        if self.few {
            self.call(Play::Box, NOBODY);
            self.box_think(&g, level);
        } else if owed && !(self.squad.sprung && self.going() > 0 && matches!(self.squad.play, Play::Squeeze | Play::Bait)) {
            self.call(Play::Gate, NOBODY);
        }
        // Nobody walks to the bonus line for nothing: one man goes, the far side shuts the door.
        if self.squad.deep_t > level.deep && matches!(self.squad.play, Play::Shape | Play::Bait) && self.going() == 0 {
            self.squad.deep_t = 0.0;
            self.call(Play::Gate, NOBODY);
            if !self.waits()
                && let Some(i) = self.best_man(g.pos, 3.2)
            {
                let kind = self.choose_tackle(i);
                self.send(i, kind, 0.0);
            }
        }
        match self.squad.play {
            Play::Shape => self.look_for_mistakes(&g, level),
            Play::Bait => self.bait_think(&g, level),
            Play::Squeeze => self.squeeze_think(&g),
            Play::Dash if self.going() == 0 && self.squad.play_t > 0.3 => self.call(Play::Shape, NOBODY),
            Play::Gate => {
                self.gate_think(&g, level);
                if !owed && g.pos.x < 3.4 && self.going() == 0 {
                    self.call(Play::Shape, NOBODY);
                }
            }
            _ => {}
        }
        if self.squad.play == Play::Box && owed {
            self.gate_think(&g, level);
        }
        self.crowded(&g, dt);
    }

    /// Keeps count of what he is giving them.
    fn watch_him(&mut self, g: &Glimpse, dt: f32) {
        let line = self.side_line();
        let baiting = self.squad.play == Play::Bait;
        let rushing = self.defenders().any(|i| {
            let gap = self.p[i].pos - g.pos;
            self.p[i].active() && gap.len() < 2.4 && g.vel.dot(gap.norm_or(V2::ZERO)) > 2.0
        });
        let s = &mut self.w.squad;
        s.play_t += dt;
        s.cool = (s.cool - dt).max(0.0);
        s.feints = (s.feints - T.feint_fade * dt).max(0.0);
        let speed = if g.running { 4.5 } else { T.anchor_speed };
        s.anchor += (g.pos - s.anchor).clamp_len(speed * dt);
        let count = |t: &mut f32, on: bool| *t = if on { *t + dt } else { (*t - 2.0 * dt).max(0.0) };
        count(&mut s.still_t, g.pos.x > 3.0 && g.vel.len() < 0.7);
        count(&mut s.side_t, g.pos.x > 2.4 && line - g.pos.z.abs() < 2.3 && !g.running);
        count(&mut s.deep_t, g.pos.x > 5.15);
        count(&mut s.corner_t, g.pos.x > 3.2 && g.pos.z.abs() > if baiting { 1.1 } else { 1.4 } && !g.running);
        count(&mut s.rush_t, rushing);
        count(&mut s.loiter_t, g.pos.x > 4.1);
        count(&mut s.back_t, g.pos.x > 2.5 && g.yaw.abs() > 1.9);
    }

    fn call(&mut self, play: Play, lead: i8) {
        if self.squad.play == play {
            return;
        }
        let rest = self.level().rest * self.rng.range(0.8, 1.3);
        let at = self.squad.anchor;
        let s = &mut self.w.squad;
        if play == Play::Shape {
            s.cool = rest;
        }
        s.play = play;
        s.play_t = 0.0;
        s.lead = lead;
        s.mate = NOBODY;
        s.sprung = false;
        s.way = if at.z > 0.0 { -1.0 } else { 1.0 };
        let pos = usize::try_from(lead).map_or(at, |i| self.p[i].pos);
        self.emit(Event { kind: EventKind::Play, play, actor: lead, target: NOBODY, pos, ..Event::default() });
    }

    fn send(&mut self, i: usize, kind: TackleKind, delay: f32) {
        let error = self.rng.signed() * self.level().aim_error;
        let b = &mut self.p[i].brain;
        b.job = Job::Go;
        b.job_t = 0.0;
        b.delay = delay;
        b.kind = kind;
        b.aim = error;
    }

    fn look_for_mistakes(&mut self, g: &Glimpse, level: &Level) {
        let missed = g.open && !self.squad.sprung;
        self.squad.sprung = g.open;
        let tired = self.breath < 6.0;
        let hurry = if tired { 0.5 } else { 1.0 };
        let near = if g.pos.z > 0.0 { 1.0 } else { -1.0 };
        if missed && self.rng.chance(level.punish) || self.squad.feints > 2.4 || self.squad.rush_t > level.rush {
            self.squad.rush_t = 0.0;
            self.squad.feints = self.squad.feints.min(1.5);
            self.strike_back(g, level, 3.4);
            return;
        }
        if self.squad.cool > 0.0 {
            return;
        }
        let s = self.squad;
        if s.side_t > level.side * hurry && self.swing(near).is_some() {
            self.squad.side_t = 0.0;
            let lead = self.neighbour(near).map_or(NOBODY, |i| i as i8);
            self.call(Play::Squeeze, lead);
        } else if s.back_t > 0.3 && self.best_man(g.pos, 2.6).is_some() || s.still_t > level.still * hurry || s.loiter_t > level.loiter * hurry {
            self.squad.loiter_t = 0.0;
            self.squad.still_t = 0.0;
            self.squad.back_t = 0.0;
            self.strike_back(g, level, 3.8);
        } else if s.corner_t > 0.5
            && let Some((lead, mate)) = self.corner(near).zip(self.trapper(near)).filter(|&(l, m)| l != m && self.free_to_go(l) && self.free_to_go(m))
        {
            self.call(Play::Bait, lead as i8);
            self.squad.mate = mate as i8;
        }
    }

    /// The moment he touches one, the man nearest him goes.
    pub(crate) fn answer_touch(&mut self) {
        let level = self.level();
        if self.guided() || self.going() > 0 || !self.rng.chance(level.punish) || self.waits() {
            return;
        }
        if let Some(i) = self.best_man(self.r().pos, 3.2) {
            let kind = self.choose_tackle(i);
            self.send(i, kind, level.reaction_ticks as f32 * TICK * 0.6);
        }
    }

    /// One man goes for a mistake, and on a good side a second goes with him.
    fn strike_back(&mut self, g: &Glimpse, level: &Level, within: f32) {
        let Some(first) = self.best_man(g.pos, within).filter(|_| !self.waits()) else {
            return;
        };
        self.call(Play::Dash, first as i8);
        let kind = self.choose_tackle(first);
        self.send(first, kind, 0.0);
        if self.rng.chance(level.together)
            && let Some(second) = self.best_man(g.pos, within)
        {
            let kind = self.choose_tackle(second);
            self.send(second, kind, level.join_delay * 0.5);
        }
    }

    /// The corner leaves a foot out, and the cover beside him waits for the reach.
    fn bait_think(&mut self, g: &Glimpse, level: &Level) {
        let (Ok(lead), Ok(mate)) = (usize::try_from(self.squad.lead), usize::try_from(self.squad.mate)) else {
            self.call(Play::Shape, NOBODY);
            return;
        };
        let sprung = self.squad.sprung;
        let lost = !self.p[lead].active() || !self.p[mate].active() || self.squad.corner_t == 0.0 || self.squad.play_t > 6.0;
        if !sprung && self.squad.side_t > level.side * 1.3 && self.swing(self.p[lead].role.side()).is_some() {
            self.squad.side_t = 0.0;
            let lead = self.neighbour(self.p[lead].role.side()).map_or(NOBODY, |i| i as i8);
            self.call(Play::Squeeze, lead);
            return;
        }
        if lost && !sprung || sprung && self.going() == 0 && self.squad.play_t > 0.4 {
            self.call(Play::Shape, NOBODY);
            return;
        }
        let side = self.p[lead].role.side();
        let line = self.side_line();
        let p = &mut self.p[lead];
        p.baiting = !sprung;
        p.brain.post = v2(6.7, side * (line - 0.75));
        p.intent = p.intent.max(0.3);
        // He hides a step inside, far enough not to be the one who is touched.
        let other = self.trapper(-side).filter(|&o| o != mate).map_or(-9.0, |o| self.p[o].brain.post.z * side);
        let hide = v2((g.pos.x + 0.7).clamp(5.0, 7.0), side * ((g.pos.z * side - T.keep).max(other + 1.3)));
        self.p[mate].brain.post = hide;
        let reach = (self.p[lead].pos - g.pos).len();
        if !sprung && (reach < 1.95 || g.act == Act::Strike) {
            self.squad.sprung = true;
            self.squad.play_t = 0.0;
            if self.free_to_go(mate) && self.rng.chance(level.punish) && !self.waits() {
                self.send(mate, TackleKind::Dash, 0.0);
            }
        }
    }

    /// The chain on his side swings across to pen him against the line.
    fn squeeze_think(&mut self, g: &Glimpse) {
        let side = if g.pos.z > 0.0 { 1.0 } else { -1.0 };
        let sprung = self.squad.sprung;
        let away = self.side_line() - g.pos.z.abs() > 3.0 || g.pos.x < 1.6;
        let pair = self.swing(side);
        if sprung && self.going() == 0 || !sprung && (away || self.squad.play_t > 2.8 || pair.is_none()) {
            self.call(Play::Shape, NOBODY);
            return;
        }
        let Some((corner, inner)) = pair.filter(|_| !sprung) else {
            return;
        };
        let line = self.side_line() - 0.4;
        for (i, off) in [(corner, v2(1.35, side * 0.15)), (inner, v2(0.55, -side * 1.15))] {
            let b = &mut self.p[i].brain;
            b.post = g.pos + off;
            b.post.z = b.post.z.clamp(-line, line);
            b.haste = 3.2;
            b.job = Job::Gate;
            self.p[i].intent = self.p[i].intent.max(0.5);
        }
        if let Some(cover) = self.who(if side > 0.0 { Role::CoverL } else { Role::CoverR }).filter(|&c| c != inner) {
            let b = &mut self.p[cover].brain;
            b.post = v2(b.post.x + 0.5, g.pos.z - side * 2.7);
        }
        let close = |i: usize| (self.p[i].pos - g.pos).len() < 1.75;
        if self.squad.play_t > 0.7 && close(inner) && (self.p[corner].pos - g.pos).len() < 2.1 {
            self.squad.sprung = true;
            self.send(corner, TackleKind::Block, 0.0);
            self.send(inner, TackleKind::Block, 0.0);
        }
    }

    /// The far corner and in run across behind him; the rest close from where they stand.
    fn gate_think(&mut self, g: &Glimpse, level: &Level) {
        let way = self.squad.way;
        let owed = self.stake() > 0;
        let order =
            if way > 0.0 { [Role::CornerL, Role::InL, Role::CoverL, Role::Centre, Role::CoverR] } else { [Role::CornerR, Role::InR, Role::CoverR, Role::Centre, Role::CoverL] };
        let mut guard = [0usize; 5];
        let mut n = 0;
        for i in order.into_iter().filter_map(|r| self.who(r)) {
            if n < level.guards as usize && !matches!(self.p[i].act, Act::Down | Act::Rise | Act::Whiff | Act::Stagger) && !self.p[i].human {
                guard[n] = i;
                n += 1;
            }
        }
        let line = self.side_line() - 0.4;
        // With a person beside them the rest shut the way and leave him the first go.
        let led = self.led();
        let limit = level.guards as usize - led as usize;
        let late = if led { T.led_delay } else { 0.0 };
        for (k, &i) in guard[..n].iter().enumerate() {
            let lane = (k as f32 - (n as f32 - 1.0) * 0.5) * T.gate_gap * way;
            let b = &mut self.p[i].brain;
            if b.job != Job::Go {
                b.job = Job::Gate;
            }
            b.post = v2((g.pos.x - T.gate_depth).clamp(0.9, 4.4), (g.pos.z * 0.9 + g.vel.z * 0.35 + lane).clamp(-line, line));
            b.haste = level.run;
            let gap = self.p[i].pos - g.pos;
            let coming = g.vel.x < -0.8 || gap.len() < 1.7;
            if owed && coming && self.squad.play_t > late && gap.x < 0.3 && gap.len() < 2.5 && self.free_to_go(i) && self.going() < limit {
                let kind = self.choose_tackle(i);
                self.send(i, kind, 0.0);
            }
        }
        if !owed {
            return;
        }
        for i in self.defenders() {
            if guard[..n].contains(&i) || !self.free_to_go(i) {
                continue;
            }
            let gap = self.p[i].pos - g.pos;
            let b = &mut self.p[i].brain;
            b.job = Job::Chase;
            b.haste = level.run * 0.92;
            b.post = g.pos + g.vel * 0.2 + gap.norm_or(v2(1.0, 0.0)) * 1.55;
            if gap.len() < 2.0 && self.going() < limit && self.squad.play_t > level.join_delay + late {
                let kind = self.choose_tackle(i);
                self.send(i, kind, 0.0);
            }
        }
    }

    /// The last few wait, then all go at once.
    fn box_think(&mut self, g: &Glimpse, level: &Level) {
        let s = self.squad;
        let missed = g.open && !s.sprung;
        self.squad.sprung = g.open;
        let hurry = if self.breath < 6.0 { 0.4 } else { 0.8 };
        let slack =
            s.loiter_t > level.wait * hurry || s.rush_t > level.rush || s.still_t > level.still * hurry || s.back_t > 0.25 || s.deep_t > level.deep * hurry || s.feints > 1.8;
        if self.going() > 0 || !(missed || slack && s.cool == 0.0) {
            return;
        }
        let near = self.best_man(g.pos, 3.4).is_some();
        if !near {
            return;
        }
        self.squad.still_t = 0.0;
        self.squad.deep_t = 0.0;
        self.squad.loiter_t = 0.0;
        self.squad.feints = 0.0;
        self.squad.cool = level.rest;
        if self.waits() {
            return;
        }
        for i in self.defenders() {
            if self.free_to_go(i) {
                let kind = self.choose_tackle(i);
                let delay = self.rng.range(0.0, level.join_delay * 0.4);
                self.send(i, kind, delay);
            }
        }
    }

    /// A man he has walked right up to does not just stand there.
    fn crowded(&mut self, g: &Glimpse, dt: f32) {
        if self.squad.play == Play::Squeeze {
            return;
        }
        let led = self.led();
        for i in self.defenders() {
            let close = (self.p[i].pos - g.pos).len() < 1.6 && self.p[i].act == Act::Move;
            let b = &mut self.p[i].brain;
            b.close_t = if close { b.close_t + dt } else { 0.0 };
            if b.close_t > if led { 0.35 + T.led_delay } else { 0.35 } && self.free_to_go(i) && self.going() == 0 {
                let kind = self.choose_tackle(i);
                self.send(i, kind, 0.0);
                if self.squad.play == Play::Shape {
                    self.call(Play::Dash, i as i8);
                }
            }
        }
    }

    /// Beside a person, the others mostly let him make the first move.
    fn waits(&mut self) -> bool {
        self.led() && !self.rng.chance(T.follow)
    }

    /// The man who stands beside `i`: the one whose hand he holds, or the nearest place to his.
    fn partner(&self, i: usize) -> Option<usize> {
        let chain = self.chains().into_iter().flatten().find_map(|(a, b)| {
            if a == i {
                Some(b)
            } else if b == i {
                Some(a)
            } else {
                None
            }
        });
        chain.filter(|&j| !self.p[j].human).or_else(|| {
            let home = self.place(self.p[i].role, self.squad.anchor);
            let far = |j: usize| (self.place(self.p[j].role, self.squad.anchor) - home).len();
            self.defenders().filter(|&j| j != i && self.p[j].active() && !self.p[j].human).min_by(|&a, &b| far(a).total_cmp(&far(b)))
        })
    }

    /// His partner keeps his place beside a person who moves, as far as the shape can bear it.
    fn follow_lead(&mut self) {
        let mut led = 0u16;
        for h in self.defenders() {
            if self.p[h].human
                && self.p[h].active()
                && let Some(mate) = self.partner(h).filter(|&m| self.p[m].brain.job != Job::Go && led >> m & 1 == 0)
            {
                led |= 1 << mate;
                self.keep_beside(h, mate);
            }
        }
    }

    fn keep_beside(&mut self, h: usize, mate: usize) {
        let home = self.place(self.p[h].role, self.squad.anchor);
        let beside = (self.place(self.p[mate].role, self.squad.anchor) - home).clamp_len(1.45);
        let pull = 0.85 * (1.0 - ramp((self.p[h].pos - home).len(), 1.8, 3.4));
        let to = self.p[h].pos + beside;
        let b = &mut self.p[mate].brain;
        b.post = b.post.lerp(to, pull);
        b.haste = b.haste.max(3.4);
    }

    /// When a person goes at a fair moment his partner goes with him, and at a good one so does another.
    pub(crate) fn follow_in(&mut self, i: usize, odds: f32) {
        // Nobody follows a man who throws himself away.
        if odds < T.join_odds[0] {
            return;
        }
        let at = self.r().pos;
        let partner = self.partner(i).filter(|&m| self.free_to_go(m) && (self.p[m].pos - at).len() < 3.6);
        if let Some(m) = partner {
            let kind = self.choose_tackle(m);
            self.send(m, kind, 0.12);
        }
        if odds > T.join_odds[1]
            && let Some(m) = self.best_man(at, 3.4)
        {
            let kind = self.choose_tackle(m);
            self.send(m, kind, 0.3);
        }
    }

    fn pile_in(&mut self, level: &Level, dt: f32) {
        self.squad.join_t -= dt;
        if self.squad.join_t > 0.0 || self.holders() + self.going() >= T.max_holders as usize {
            return;
        }
        let at = self.r().pos;
        if let Some(i) = self.best_man(at, 9.0) {
            let kind = self.choose_tackle(i);
            self.send(i, kind, 0.0);
        }
        self.squad.join_t = level.join_delay * self.w.rng.range(0.7, 1.4);
    }

    /// His fake lands: somebody comes for a hand that is not there, or nobody does.
    pub(crate) fn sell_feint(&mut self) {
        let heat = self.squad.feints;
        self.squad.feints += 1.0;
        if self.guided() {
            return;
        }
        let at = *self.r();
        let trap = self.squad.play == Play::Bait && !self.squad.sprung;
        let level = self.level();
        let near = |i: usize| (self.p[i].pos - at.pos).len();
        let victim = if trap && let Ok(mate) = usize::try_from(self.squad.mate) {
            Some(mate)
        } else {
            self.defenders().filter(|&i| self.p[i].facing().dot(at.pos - self.p[i].pos) > 0.0).filter(|&i| self.p[i].active()).min_by(|&a, &b| near(a).total_cmp(&near(b)))
        };
        let Some(i) = victim.filter(|&i| near(i) < T.feint_sight && self.p[i].act == Act::Move && !self.p[i].human) else {
            return;
        };
        // Nobody falls for a hand waved from the baulk line.
        let odds =
            ramp(at.pos.x, 3.4, 4.6) * lerp(T.nerve[2], 1.0, ramp(self.time, T.nerve[0], T.nerve[1])) * level.bite * T.hot[self.p[i].slot as usize] * if trap { 1.0 } else { 0.75 }
                / lerp(T.thin, 1.0, (self.active() as f32 - 3.0) / 4.0)
                / (1.0 + T.feint_tired * 1.5 * heat);
        if self.rng.chance(odds) {
            self.p[i].brain.bite_t = self.w.rng.range(0.08, 0.18);
            self.p[i].brain.job = Job::Shape;
            if trap {
                self.squad.sprung = true;
                self.squad.play_t = 0.0;
            }
        }
    }

    pub(crate) fn defender_think(&mut self, i: usize, dt: f32) -> Input {
        if !self.p[i].active() || self.phase != Phase::Raid {
            return Input::default();
        }
        let level = self.level();
        let g = self.reckon(level);
        let me = self.p[i];
        let gap = me.pos - g.pos;
        if me.act != Act::Move {
            if !matches!(me.act, Act::Windup | Act::Tackle) {
                self.p[i].brain.job = Job::Shape;
            }
            self.p[i].brain.bite_t = 0.0;
            return Input::default();
        }
        if me.brain.bite_t > 0.0 {
            let p = &mut self.p[i];
            p.brain.bite_t -= dt;
            if p.brain.bite_t <= 0.0 {
                p.brain.bite_t = 0.0;
                p.dir = -gap.norm_or(v2(1.0, 0.0));
                p.vel = p.dir * libm::sqrtf(14.0 * (gap.len() - T.lure_gap).max(0.0)).clamp(1.0, T.lure_speed);
                p.intent = 0.0;
                p.start(Act::Stagger, T.lure_time, 0.0);
            }
            return Input::default();
        }
        if me.brain.job == Job::Go {
            return self.go_for_him(i, &g, level, dt);
        }
        let mut to = me.brain.post;
        let keep = if self.guided() {
            0.0
        } else if me.baiting {
            T.bait_keep
        } else if me.brain.job == Job::Shape {
            T.keep
        } else {
            1.3
        };
        let dist = gap.len();
        let mut haste = me.brain.haste;
        if dist < keep + 0.2 {
            let back = (gap.norm_or(v2(1.0, 0.0)) + v2(0.4, 0.0)).norm_or(v2(1.0, 0.0));
            to = to.lerp(me.pos + back * 1.2, ramp(dist, keep + 0.2, keep - 0.1));
            haste = haste.max(3.0);
        }
        // Nobody stands in a team mate's way.
        for j in self.defenders() {
            let apart = me.pos - self.p[j].pos;
            if j != i && self.p[j].active() && me.link != j as i8 && apart.len() < 1.2 {
                to += apart.norm_or(v2(0.0, if i < j { -1.0 } else { 1.0 })) * (1.3 - apart.len());
            }
        }
        let b = &mut self.p[i].brain;
        b.sway += dt * 2.1;
        let sway = v2(sin(b.sway) * 0.1, 0.0);
        let err = to + sway - me.pos;
        self.p[i].brain.haste = if err.len() > 1.5 { haste.max(3.6) } else { haste };
        let mood = if me.baiting { 0.35 } else { 0.25 * ramp(dist, 3.2, 1.8) };
        self.p[i].intent = toward(me.intent, mood, 1.4 * dt);
        Input { stick: if err.len() < 0.07 { V2::ZERO } else { (err * 2.6).clamp_len(1.0) }, ..Input::default() }
    }

    /// Told to go: he runs at him, sets himself where the raider can see it, and launches.
    fn go_for_him(&mut self, i: usize, g: &Glimpse, level: &Level, dt: f32) -> Input {
        let held = self.r().act == Act::Struggle;
        let p = &mut self.p[i];
        if p.brain.delay > 0.0 {
            p.brain.delay -= dt;
            return Input::default();
        }
        p.brain.job_t += dt;
        p.brain.haste = level.run;
        p.intent = toward(p.intent, 0.6, 3.0 * dt);
        let to = g.pos + g.vel * 0.25 - p.pos;
        let near = (g.pos - p.pos).len();
        if p.brain.job_t > 1.6 && !held {
            p.brain.job = Job::Shape;
            return Input::default();
        }
        // He settles which hold it will be only once he is near enough to take it, unless he goes hand in hand.
        let chained = p.brain.kind == TackleKind::Block && p.link >= 0;
        let far = if g.running { 2.2 } else { 1.95 };
        if near < if chained { 1.75 } else { far } {
            let kind = if chained { TackleKind::Block } else { self.choose_tackle(i) };
            self.wind_up(i, kind, if held { 0.16 } else { level.windup });
            return Input::default();
        }
        Input { stick: to.norm_or(V2::ZERO), ..Input::default() }
    }

    /// The guided first raid: they stand and wait, one steps up to be touched, one shows a slow tackle and holds it until he dodges.
    fn lesson_think(&mut self) {
        if self.led() {
            self.follow_lead();
            return;
        }
        let at = self.r().pos;
        let step = self.lesson;
        let base = v2(1.0, 0.0);
        for i in self.defenders() {
            self.p[i].brain.post = self.place(self.p[i].role, base);
        }
        let near = |s: &Sim, i: usize| (s.p[i].pos - at).len();
        if step == Lesson::Home {
            for i in self.defenders() {
                let b = &mut self.p[i].brain;
                b.job = Job::Chase;
                b.post = v2((at.x + 1.8).max(1.5), b.post.z * 0.8);
                b.haste = 2.6;
            }
            return;
        }
        if step == Lesson::Wait {
            return;
        }
        let lead = usize::try_from(self.squad.lead).ok().filter(|&i| self.p[i].active());
        let lead = lead.or_else(|| self.defenders().filter(|&i| self.p[i].active()).min_by(|&a, &b| near(self, a).total_cmp(&near(self, b))));
        let Some(i) = lead else {
            return;
        };
        self.squad.lead = i as i8;
        let stand = if step == Lesson::Offer { 1.45 } else { 1.7 };
        let away = (self.p[i].pos - at).norm_or(v2(1.0, 0.0));
        let ready = near(self, i) < stand + 0.25 && at.x > 2.0;
        let done = self.squad.sprung;
        let p = &mut self.p[i];
        if at.x > 2.0 {
            p.brain.post = at + away * stand;
        }
        p.brain.haste = 2.2;
        if step == Lesson::Tackle {
            match p.act {
                Act::Move if ready && !done => self.wind_up(i, TackleKind::Thigh, 1.0),
                Act::Windup => p.act_t = p.act_t.min(p.act_span - 2.0 * TICK),
                _ => {}
            }
        }
    }

    /// His dodge lets the held tackle go, straight past him.
    pub(crate) fn release_lesson_tackle(&mut self) -> bool {
        let Some(i) = usize::try_from(self.squad.lead).ok().filter(|&i| self.lesson == Lesson::Tackle && self.p[i].act == Act::Windup && self.p[i].act_t > 0.45) else {
            return false;
        };
        self.squad.sprung = true;
        self.p[i].act_t = self.p[i].act_span;
        true
    }
}
