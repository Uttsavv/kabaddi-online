//! What a person may stake more on: a dash that leaves him open, and an awakening that leaves him worn out.
use crate::kinds::*;
use crate::math::*;
use crate::tune::{Gait, T};
use crate::world::*;

impl World {
    pub(crate) fn awake(&self, i: usize) -> bool {
        self.p[i].human && self.awake == self.p[i].side as i8 && self.awake_t > 0.0
    }

    pub(crate) fn weary(&self, i: usize) -> bool {
        self.p[i].human && self.awake == self.p[i].side as i8 && self.weary_t > 0.0
    }

    /// How fast man `i` goes now, against his usual pace.
    pub(crate) fn pace(&self, i: usize) -> f32 {
        let drive = if self.awake(i) {
            T.awake_pace
        } else if self.weary(i) {
            T.weary_pace
        } else {
            1.0
        };
        drive * if self.p[i].open_t > 0.0 { T.burst_pace } else { 1.0 }
    }

    pub(crate) fn may_burst(&self, i: usize) -> bool {
        let p = &self.p[i];
        let ready = p.buf_burst > 0 && p.act == Act::Move && p.burst_t <= 0.0 && p.open_t <= 0.0;
        ready && self.phase == Phase::Raid && !self.guided() && !self.weary(i) && (self.awake(i) || p.stamina >= T.burst_stamina * 0.8)
    }

    /// A person's side burns hotter for what he dared.
    pub(crate) fn stoke(&mut self, i: usize, by: f32) {
        let p = &self.p[i];
        if p.human && self.config.mode != Mode::Lesson && !self.awake(i) && !self.weary(i) {
            let fire = &mut self.fire[p.side as usize];
            *fire = sat(*fire + by);
        }
    }
}

impl Gait {
    pub(crate) fn times(self, k: f32) -> Gait {
        Gait { forward: self.forward * k, side: self.side * k, back: self.back * k, ..self }
    }
}

impl Sim {
    pub(crate) fn start_burst(&mut self, i: usize) {
        let free = self.awake(i);
        let p = &mut self.p[i];
        p.buf_burst = 0;
        p.dir = p.wish.norm_or(p.facing());
        p.burst_t = T.burst.span;
        p.lean = 0.0;
        if !free {
            p.stamina = (p.stamina - T.burst_stamina).max(0.0);
        }
        let e = Event { kind: EventKind::Burst, actor: i as i8, target: NOBODY, pos: p.pos, ..Event::default() };
        if p.raider && !free {
            self.breath = (self.breath - T.burst_breath).max(0.0);
        }
        self.emit(e);
        if self.p[i].raider {
            self.brace(i);
        }
    }

    /// A set man who sees the dash coming at him goes to meet it. One off balance, looking away or busy cannot.
    fn brace(&mut self, i: usize) {
        let r = self.p[i];
        let sure = T.level(self.config.difficulty).brace;
        let way = |p: &Player| r.pos - p.pos;
        let met = self
            .defenders()
            .filter(|&k| {
                let (p, gap) = (&self.p[k], way(&self.p[k]));
                !p.human && p.active() && p.act == Act::Move && gap.len() < T.brace_range && r.dir.dot(-gap.norm_or(r.dir)) > 0.75 && p.facing().dot(gap.norm_or(p.facing())) > 0.5
            })
            .min_by(|&a, &b| way(&self.p[a]).len().total_cmp(&way(&self.p[b]).len()));
        if let Some(k) = met
            && self.rng.chance(sure)
        {
            let span = self.w.rng.range(T.brace_windup[0], T.brace_windup[1]);
            self.wind_up(k, self.choose_tackle(k), span);
        }
    }

    /// A dash that turns into a dodge fools more than the man who came: whoever was moving in behind him goes the wrong way too.
    pub(crate) fn wrong_foot(&mut self, tackler: usize) {
        let at = self.r().pos;
        let far = |p: &Player| (p.pos - at).len();
        let fooled = self
            .defenders()
            .filter(|&k| k != tackler && !self.p[k].human && self.p[k].active() && self.p[k].act == Act::Move && far(&self.p[k]) < T.wrong_foot)
            .min_by(|&a, &b| far(&self.p[a]).total_cmp(&far(&self.p[b])));
        // They fall for it less each time he does it.
        let sold = T.level(self.config.difficulty).bite * 1.3 / (1.0 + 0.5 * self.squad.feints);
        self.squad.feints += 1.0;
        if let Some(k) = fooled
            && self.rng.chance(sold)
        {
            self.p[k].brain.bite_t = 0.05;
            self.p[k].brain.job = Job::Shape;
        }
    }

    /// One tick of a dash. He is off balance once it is over.
    pub(crate) fn burst_run(&mut self, i: usize, dt: f32) {
        let open = if self.awake(i) { 0.4 } else { 1.0 } * T.burst_open;
        let p = &mut self.p[i];
        p.vel = p.dir * (T.burst.distance / T.burst.span);
        p.yaw = turn(p.yaw, p.dir.yaw(), 16.0 * dt);
        p.burst_t -= dt;
        if p.burst_t <= 0.0 {
            p.burst_t = 0.0;
            p.open_t = open;
            p.vel = p.vel * 0.45;
        }
    }

    pub(crate) fn awaken(&mut self, i: usize) {
        let side = self.p[i].side as usize;
        if self.fire[side] < 1.0 || self.phase != Phase::Raid || self.guided() || self.awake != NOBODY || !self.p[i].active() {
            return;
        }
        self.fire[side] = 0.0;
        self.awake = side as i8;
        self.awake_t = T.awake;
        self.p[i].stamina = 1.0;
        self.p[i].open_t = 0.0;
        if self.p[i].act == Act::Struggle {
            self.grip -= T.awake_wrench;
        }
        let pos = self.p[i].pos;
        self.emit(Event { kind: EventKind::Awaken, actor: i as i8, target: NOBODY, pos, ..Event::default() });
    }

    pub(crate) fn awake_step(&mut self, dt: f32) {
        if self.awake_t > 0.0 {
            self.awake_t -= dt;
            if self.awake_t <= 0.0 {
                self.awake_t = 0.0;
                self.weary_t = T.weary;
            }
        } else if self.weary_t > 0.0 {
            self.weary_t = (self.weary_t - dt).max(0.0);
            for i in 0..PLAYERS {
                if self.weary(i) {
                    self.p[i].stamina = 0.0;
                }
            }
            if self.weary_t == 0.0 {
                self.awake = NOBODY;
            }
        }
    }
}
