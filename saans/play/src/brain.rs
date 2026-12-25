use crate::moves::{Act, Dodge, Input, Level, Tackle};
use crate::raid::{DefenderState, Event, Raid, RaiderState, Seat, toward};
use crate::rng::Rng;
use glam::{Vec2, vec2};
use saans_rules::mat;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Plan {
    Probe,
    Strike,
    GoHome,
}

#[derive(Clone, Debug)]
pub(crate) struct Brain {
    plan: Plan,
    plan_left: f32,
    weave: f32,
    greed: f32,
    lean_left: f32,
    answer: Option<(f32, Dodge)>,
    commit_wait: f32,
    beat_cooldown: f32,
}

impl Brain {
    pub(crate) fn new(rng: &mut Rng) -> Self {
        Brain {
            plan: Plan::Probe,
            plan_left: rng.range(2.5, 6.0),
            weave: rng.range(-1.0, 1.0),
            greed: rng.unit(),
            lean_left: 0.0,
            answer: None,
            commit_wait: 1.2,
            beat_cooldown: 0.0,
        }
    }
}

impl Raid {
    fn raider_skill(&self) -> f32 {
        match self.setup.seat {
            Seat::Defence => self.setup.level.reading(),
            Seat::Raider | Seat::Nobody => 0.62,
        }
    }

    /// A computer raider answers a tackle at the moment it starts, better when its stance fits.
    pub(crate) fn plan_answer(&mut self, tackle: Tackle, seconds: f32, i: usize) {
        if self.setup.seat == Seat::Raider || self.brain.answer.is_some() {
            return;
        }
        let right = tackle.beaten_by();
        let settled = self.raider.state == RaiderState::Free;
        let gap = self.defenders[i].pos.distance(self.raider.pos);
        let fit = if self.raider.lean == right {
            1.15
        } else {
            0.72
        };
        let room = ((gap - 0.6) / 1.2).clamp(0.25, 1.0);
        let composure = if settled { 1.0 } else { 0.25 };
        let p = self.raider_skill() * fit * room * composure;
        let kind = if self.rng.chance(p) {
            right
        } else if self.rng.chance(0.5) {
            self.rng.pick(&Dodge::ALL)
        } else {
            return;
        };
        self.brain.answer = Some((seconds + 0.02, kind));
    }

    pub(crate) fn think_raider(&mut self, dt: f32) -> Input {
        let skill = self.raider_skill();
        self.brain.plan_left -= dt;
        self.brain.lean_left -= dt;
        if self.brain.lean_left <= 0.0 {
            self.raider.lean = self.rng.pick(&Dodge::ALL);
            self.brain.lean_left = self.rng.range(1.0, 2.0);
        }
        if let RaiderState::Held { .. } = self.raider.state {
            self.brain.beat_cooldown -= dt;
            let tap = self.beat_error() < 0.12 && self.brain.beat_cooldown <= 0.0;
            if tap {
                self.brain.beat_cooldown = 0.3;
            }
            let act = (tap && self.rng.chance(skill * 0.8)).then_some(Act::Touch);
            return Input {
                steer: Vec2::ZERO,
                act,
            };
        }
        if let Some((left, kind)) = self.brain.answer {
            self.brain.answer = (left > dt).then_some((left - dt, kind));
            if left <= dt {
                return Input {
                    steer: self.escape_steer(),
                    act: Some(Act::Dodge(kind)),
                };
            }
        }
        let side = self.setup.raiders.index();
        if self.focus[side] >= 1.0 && self.entered {
            return Input {
                steer: Vec2::ZERO,
                act: Some(Act::Zone),
            };
        }

        let fallen = self
            .nearest_defender(|d| {
                !d.touched
                    && matches!(
                        d.state,
                        DefenderState::Broken { .. } | DefenderState::Sprawl { .. }
                    )
            })
            .filter(|&i| self.defenders[i].pos.distance(self.raider.pos) < 1.5);
        if self.raider.state == RaiderState::Free
            && let Some(i) = fallen
            && self.rng.chance(skill * 0.12)
        {
            return Input {
                steer: toward(self.raider.pos, self.defenders[i].pos),
                act: Some(Act::Touch),
            };
        }

        let careless = self
            .nearest_defender(|d| !d.touched && d.ready())
            .filter(|&i| self.defenders[i].pos.distance(self.raider.pos) < 1.35);
        if self.raider.state == RaiderState::Free
            && let Some(i) = careless
            && self.rng.chance(skill * 0.07)
        {
            return Input {
                steer: toward(self.raider.pos, self.defenders[i].pos),
                act: Some(Act::Touch),
            };
        }

        let scored = self.touches() > 0;
        let greedy = self.brain.greed > 0.75 && self.touches() < 2 && self.grips() == 0;
        let caution = if self.setup.seat == Seat::Defence {
            5.0
        } else {
            14.0
        };
        let patience = if self.setup.do_or_die {
            6.5
        } else {
            8.0 + caution * (1.0 - self.brain.greed)
        };
        if (scored && !greedy) || self.clock < patience {
            self.brain.plan = Plan::GoHome;
        } else if self.brain.plan_left <= 0.0 {
            self.brain.plan = match self.brain.plan {
                Plan::Probe => Plan::Strike,
                Plan::Strike => Plan::Probe,
                Plan::GoHome => Plan::GoHome,
            };
            self.brain.plan_left = match self.brain.plan {
                Plan::Strike => self.rng.range(0.5, 1.1),
                Plan::Probe | Plan::GoHome => self.rng.range(2.2, 4.5),
            };
            self.brain.weave = self.rng.range(-1.0, 1.0);
        }
        if self.setup.do_or_die && !scored && self.brain.plan == Plan::GoHome && self.clock > 3.5 {
            self.brain.plan = Plan::Strike;
        }

        match self.brain.plan {
            Plan::GoHome => Input {
                steer: self.escape_steer(),
                act: None,
            },
            Plan::Probe => {
                let sway = (self.elapsed * 1.7).sin() * 0.7;
                let depth = if self.crossed_baulk { 2.7 } else { 4.0 };
                let want = vec2(self.brain.weave * 2.4 + sway, depth);
                Input {
                    steer: ((want - self.raider.pos) * 1.6).clamp_length_max(0.8),
                    act: None,
                }
            }
            Plan::Strike => {
                let Some(i) = self.nearest_defender(|d| !d.touched) else {
                    return Input {
                        steer: self.escape_steer(),
                        act: None,
                    };
                };
                let gap = self.defenders[i].pos.distance(self.raider.pos);
                let calm = self.threat().is_none();
                let act = (gap < 1.5 && calm && self.rng.chance(0.04 + skill * 0.06))
                    .then_some(Act::Touch);
                Input {
                    steer: toward(self.raider.pos, self.defenders[i].pos),
                    act,
                }
            }
        }
    }

    fn escape_steer(&self) -> Vec2 {
        let pos = self.raider.pos;
        let mut steer = vec2(0.0, -1.0);
        for d in self.defenders.iter().filter(|d| !d.stepped_out) {
            let gap = pos - d.pos;
            let near = (1.9 - gap.length()).max(0.0);
            if d.pos.y < pos.y + 0.4 {
                steer.x += gap.x.signum() * near * 0.9;
            }
        }
        steer.x -= (pos.x / mat::PLAY_HALF_WIDTH).powi(3) * 0.8;
        steer.normalize_or(vec2(0.0, -1.0))
    }

    pub(crate) fn guard_target(&self, i: usize) -> Vec2 {
        let raider = self.raider.pos;
        let d = &self.defenders[i];
        let post = self.post(i);
        if let RaiderState::Held { .. } = self.raider.state {
            return raider + toward(raider, d.pos) * 0.55;
        }
        if let Some((partner, _)) = self.link
            && partner == i
        {
            let lead = &self.defenders[self.lead];
            let beside = toward(lead.pos, raider).perp();
            let sign = if (d.pos - lead.pos).dot(beside) < 0.0 {
                -1.0
            } else {
                1.0
            };
            return lead.pos + beside * sign * 0.95;
        }
        if self.contact {
            let ahead = raider + self.raider.vel * 0.35;
            let flank = (post.x - raider.x).clamp(-1.3, 1.3);
            return vec2(ahead.x + flank * 0.55, (ahead.y - 0.75).max(0.4));
        }
        let mut want = vec2(post.x + raider.x * 0.12, post.y);
        if raider.y > 2.4 && (post.x - raider.x).abs() > 2.6 {
            want.y = (raider.y + 0.5).min(post.y);
            want.x = post.x * 0.93;
        }
        let gap = want - raider;
        let keep = 1.95;
        if gap.length() < keep {
            want = raider + gap.normalize_or(vec2(0.0, 1.0)) * keep;
        }
        vec2(
            want.x.clamp(-3.75, 3.75),
            want.y.clamp(0.6, mat::HALF_LENGTH - 0.25),
        )
    }

    pub(crate) fn think_defence(&mut self, dt: f32, has_captain: bool, events: &mut Vec<Event>) {
        self.brain.commit_wait -= dt * if self.contact { 2.5 } else { 1.0 };
        if self.brain.commit_wait > 0.0
            || !self.entered
            || matches!(self.raider.state, RaiderState::Held { .. })
            || self.threat().is_some() && (self.setup.level == Level::Rookie || !self.contact)
        {
            return;
        }
        let level = self.setup.level;
        let aggression = if self.setup.seat == Seat::Raider {
            level.aggression()
        } else {
            0.9
        };
        let recovering = match self.raider.state {
            RaiderState::Reaching { t, limb, .. } => t > limb.seconds() * 0.4,
            RaiderState::Free | RaiderState::Dodging { .. } | RaiderState::Held { .. } => false,
        };
        for i in 0..self.defenders.len() {
            let d = &self.defenders[i];
            let gap = d.pos.distance(self.raider.pos);
            let captained = has_captain && i == self.lead;
            if captained || !d.ready() || d.cooldown > 0.0 || gap > 2.15 {
                continue;
            }
            let behind = d.pos.y < self.raider.pos.y;
            let mut rate = 1.5 * aggression;
            rate *= if self.raider.pos.y > mat::BAULK {
                1.5
            } else {
                1.0
            };
            rate *= if recovering { 4.0 } else { 1.0 };
            rate *= if self.contact { 2.6 } else { 1.0 };
            rate *= if behind { 1.6 } else { 1.0 };
            rate *= if has_captain { 0.4 } else { 1.0 };
            if !self.rng.chance(rate * dt) {
                continue;
            }
            let habit = match (d.player, behind) {
                (0 | 6, _) => Tackle::Ankle,
                (2 | 4, _) => Tackle::Dash,
                (_, _) => Tackle::Waist,
            };
            let tackle = if self.rng.chance(0.3) {
                self.rng.pick(&Tackle::ALL)
            } else {
                habit
            };
            let windup = if self.setup.seat == Seat::Raider {
                level.windup()
            } else {
                0.42
            };
            let seconds = windup * if self.contact { 0.85 } else { 1.0 };
            self.begin_windup(i, tackle, seconds, events);
            if self.setup.seat == Seat::Raider && self.rng.chance(level.feint()) {
                let other = self.rng.pick(&Tackle::ALL);
                if let DefenderState::Windup { feint, .. } = &mut self.defenders[i].state {
                    *feint = Some(other).filter(|&o| o != tackle);
                }
            }
            self.brain.commit_wait = self.rng.range(0.9, 1.7) / aggression;
            return;
        }
    }

    #[must_use]
    pub fn defender_is_down(&self, i: usize) -> bool {
        matches!(
            self.defenders[i].state,
            DefenderState::Broken { .. } | DefenderState::Sprawl { .. }
        )
    }
}
