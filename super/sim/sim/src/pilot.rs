//! The robot raider: he walks in, reads the shape, fakes, takes the man who is off balance, and gets home while there is a way.
use crate::kinds::*;
use crate::math::*;
use crate::tune::{T, TICK};
use crate::world::*;

#[derive(Clone, Copy)]
struct Mind {
    react: u8,
    notice: f32,
    /// Seconds he misjudges a dodge by.
    slack: f32,
    feints: f32,
    /// How long he looks before he settles for an empty raid.
    patience: [f32; 2],
    /// Chance that a second touch on offer keeps him in.
    greed: f32,
    /// Touches a set man at full stretch when nothing better comes.
    gamble: f32,
    beat: f32,
    /// How deep he works, how wide he ranges, and how fast he changes sides.
    deep: f32,
    wide: f32,
    pace: f32,
    /// Chance that he goes for the bonus line when it pays.
    bonus: f32,
    /// How much more often than that his skill makes him try it.
    bold: f32,
    /// Chance in a tick that he takes another man who is within reach on his way home.
    grab: f32,
    /// Chance in a tick that he takes a person who has come out to meet him on his way in.
    pounce: f32,
}

const PLAIN: Mind = Mind {
    react: 0,
    notice: 0.0,
    slack: 0.0,
    feints: 0.0,
    patience: [0.0; 2],
    greed: 0.0,
    gamble: 0.0,
    beat: 0.0,
    deep: 0.0,
    wide: 1.0,
    pace: 1.0,
    bonus: 0.0,
    bold: 1.0,
    grab: 0.0,
    pounce: 0.03,
};

impl Mind {
    /// What a man's own way of raiding makes of his skill.
    fn of(self, style: Style) -> Mind {
        let m = self;
        let wait = |k: f32| m.patience.map(|p| p * k);
        match style {
            Style::Any => m,
            // Long arms: he stays at the edge of the mat and tries a set man from full stretch.
            Style::Reach => Mind { gamble: m.gamble * 4.0, feints: m.feints * 0.7, patience: wait(1.0), deep: 0.1, bonus: 0.15, ..m },
            // Quick feet: side to side at speed, one touch and gone.
            Style::Sprinter => Mind { gamble: m.gamble * 4.0, patience: wait(0.9), greed: 0.0, deep: 0.35, wide: 1.3, pace: 1.6, bonus: 0.1, ..m },
            // He goes in deep and wide where the chains are, and trusts himself to go under them.
            Style::Dubki => Mind { notice: (m.notice + 0.1).min(0.95), deep: 0.4, wide: 1.4, bonus: 0.3, ..m },
            // He fakes and waits for somebody to lose his nerve.
            Style::Patient => Mind { gamble: m.gamble * 0.4, feints: (m.feints * 1.3).min(1.0), patience: wait(1.3), pace: 0.8, bonus: 0.25, ..m },
        }
    }
}

const MINDS: [Mind; 3] = [
    Mind { react: 24, notice: 0.3, slack: 0.18, feints: 0.5, patience: [8.0, 14.0], greed: 0.1, gamble: 0.8, beat: 0.24, bold: 0.5, grab: 0.0, pounce: 0.03, ..PLAIN },
    Mind { react: 17, notice: 0.75, slack: 0.07, feints: 0.8, patience: [9.0, 16.0], greed: 0.2, gamble: 1.0, beat: 0.27, bold: 1.25, grab: 0.16, ..PLAIN },
    Mind { react: 14, notice: 0.92, slack: 0.04, feints: 1.0, patience: [9.0, 16.0], greed: 0.25, gamble: 0.6, beat: 0.28, bold: 1.8, grab: 0.3, ..PLAIN },
];

const ENTER: u8 = 0;
const PROBE: u8 = 1;
const TAKE: u8 = 2;
const HOME: u8 = 3;

impl Sim {
    pub(crate) fn pilot_reset(&mut self, slot: usize) {
        let w = &mut self.w;
        let side = if w.rng.chance(0.5) { 1.0 } else { -1.0 };
        let own = match slot {
            3 => Style::Reach,
            1 => Style::Dubki,
            5 => Style::Sprinter,
            _ => Style::Patient,
        };
        let style = if w.config.mode == Mode::Match && w.config.style == Style::Any { own } else { w.config.style };
        w.pilot = Pilot { style, side, watch: NOBODY, dodge_at: -1.0, rest_t: 0.6, patience: w.rng.unit(), sway: w.rng.range(0.0, TAU), ..Pilot::default() };
    }

    pub(crate) fn pilot_think(&mut self, dt: f32) -> Input {
        if self.phase != Phase::Raid || self.config.skill == Skill::Idle {
            return Input::default();
        }
        let mind = &MINDS[self.config.skill as usize - 1].of(self.pilot.style);
        if self.guided() && self.led() {
            return self.lesson_raider(mind, dt);
        }
        let r = *self.r();
        let g = &mut self.w.pilot;
        g.stage_t += dt;
        g.sway += dt;
        g.rest_t -= dt;
        g.tap_t -= dt;
        if r.act == Act::Struggle {
            let press = g.tap_t <= 0.0;
            if press {
                g.tap_t = mind.beat * self.w.rng.range(1.0, T.fumble);
            }
            return Input { stick: v2(-1.0, 0.0), touch: press && !r.was_touch, dodge: false };
        }
        if self.booked() != NOBODY {
            return Input { stick: r.wish, ..Input::default() };
        }
        let dodge = self.pilot_dodge(mind, dt);
        if let Some(stick) = dodge {
            return Input { stick, touch: false, dodge: !r.was_dodge };
        }
        let patience = lerp(mind.patience[0], mind.patience[1], self.pilot.patience);
        let stake = self.stake();
        let late = self.time > patience && (self.baulk && !self.do_or_die || stake > 0) || self.breath < r.pos.x / 3.5 + 2.5;
        if self.pilot.stage != HOME && (late || stake > 0) {
            let ripe = self.touchable().is_some_and(|t| self.p[t].act == Act::Stagger);
            if late || !(ripe && self.rng.chance(mind.greed * 0.2)) {
                self.pilot.stage = HOME;
                self.pilot.stage_t = 0.0;
            }
        }
        let stage = self.pilot.stage;
        match stage {
            ENTER if self.touchable().is_some_and(|t| self.p[t].human && self.opening(t) > 0.85) && self.w.rng.chance(mind.pounce) => {
                Input { stick: V2::ZERO, touch: !r.was_touch, dodge: false }
            }
            ENTER => {
                let to = v2(3.9, self.pilot.side * 1.6) - r.pos;
                if to.len() < 0.5 {
                    self.pilot.stage = PROBE;
                    self.pilot.stage_t = 0.0;
                }
                // Some stroll in and some stride in.
                Input { stick: to.clamp_len(lerp(0.65, 1.0, self.pilot.patience * 3.3 % 1.0)), ..Input::default() }
            }
            // On his way he takes whoever stands within reach and is not set for it.
            HOME if stake < 3 && self.touchable().is_some_and(|t| self.opening(t) > 0.8) && self.w.rng.chance(mind.grab) => {
                Input { stick: self.way_home(r.pos), touch: !r.was_touch, dodge: false }
            }
            HOME => Input { stick: self.way_home(r.pos), ..Input::default() },
            _ => self.pilot_probe(mind),
        }
    }

    fn pilot_probe(&mut self, mind: &Mind) -> Input {
        let r = *self.r();
        let lured = self.defenders().filter(|&i| {
            self.p[i].active() && (self.p[i].act == Act::Stagger || self.p[i].human && self.p[i].act == Act::Whiff) && self.p[i].act_t > mind.react as f32 * TICK * 0.8
        });
        let lured = lured.map(|i| ((self.p[i].pos - r.pos).len(), i)).filter(|d| d.0 < if self.p[d.1].human { 3.3 } else { 2.3 }).min_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((dist, i)) = lured {
            self.pilot.stage = TAKE;
            let stick = (self.p[i].pos - r.pos).norm_or(V2::ZERO);
            return Input { stick, touch: dist < T.touch_range && !r.was_touch, dodge: false };
        }
        self.pilot.stage = PROBE;
        let near = self.defenders().filter(|&i| self.p[i].active()).map(|i| ((self.p[i].pos - r.pos).len(), i)).min_by(|a, b| a.0.total_cmp(&b.0));
        let Some((dist, i)) = near else {
            return Input::default();
        };
        if self.pilot.rest_t <= 0.0 {
            let mark = self.touchable();
            if mark.is_some_and(|t| self.opening(t) > 0.85) || mark.is_some() && self.rng.chance(mind.gamble * 0.05) {
                self.pilot.rest_t = 0.8;
                return Input { stick: (self.p[i].pos - r.pos).norm_or(V2::ZERO), touch: !r.was_touch, dodge: false };
            }
            if mark.is_none() && dist < 3.0 {
                self.pilot.rest_t = self.w.rng.range(1.6, 3.2);
                if self.rng.chance(mind.feints) {
                    return Input { stick: V2::ZERO, touch: !r.was_touch, dodge: false };
                }
                if self.rng.chance(0.4) {
                    self.pilot.side = -self.pilot.side;
                }
            }
        }
        // He never stands still, works both sides, and steps deeper as the raid goes on.
        let mut deep = lerp(4.2, 5.7, ramp(self.time, 4.0, 10.0)) + mind.deep + sin(self.pilot.sway * 1.7 * mind.pace) * 0.5;
        let wide = self.pilot.side * 1.7 * mind.wide + sin(self.pilot.sway * 1.1 * mind.pace) * 1.1 * mind.wide;
        if self.bonus_open && !self.bonus && self.time > 3.0 && self.pilot.patience * 7.7 % 1.0 < mind.bonus * mind.bold {
            deep = 6.4;
        }
        if self.squad.play == Play::Squeeze && r.pos.z.abs() > 2.2 {
            self.pilot.side = -r.pos.z.signum();
        }
        let to = v2(if self.baulk { deep } else { 4.9 }, wide) - r.pos;
        Input { stick: (to * 1.4).clamp_len(1.0), ..Input::default() }
    }

    /// The guided defence: he walks in, reaches for the player and stays there until he hops back, stands off, then turns his back until he is tackled.
    fn lesson_raider(&mut self, mind: &Mind, dt: f32) -> Input {
        let Some(h) = self.captain() else {
            return Input::default();
        };
        let r = *self.r();
        if self.lesson != Lesson::Open
            && let Some(stick) = self.pilot_dodge(mind, dt)
        {
            return Input { stick, touch: false, dodge: !r.was_dodge };
        }
        let at = self.p[h].pos;
        let front = v2(if at.x > 4.9 { -1.0 } else { 1.0 }, 0.0);
        let to = match self.lesson {
            Lesson::Reach => at + front * 1.5,
            Lesson::Guard => at + front * 2.5,
            // Caught flat: he stays where he is once the player goes.
            Lesson::Open if self.p[h].act != Act::Move => r.pos,
            Lesson::Open => at + front * 1.95,
            _ => v2(3.3, at.z * 0.5 + sin(self.pilot.sway) * 0.8),
        };
        self.pilot.sway += dt;
        if self.lesson == Lesson::Reach && r.act == Act::Move && (at - r.pos).len() < 1.68 {
            let r = self.rm();
            r.target = h as i8;
            r.limb = Limb::HandR;
            r.dir = (at - r.pos).norm_or(V2::ZERO);
            r.hit = false;
            r.live = false;
            r.travel = 0.0;
            r.start(Act::Strike, T.touch_startup + T.touch_active + T.touch_recover[1], T.touch_startup);
        }
        Input { stick: ((to - r.pos) * 1.8).clamp_len(1.0), ..Input::default() }
    }

    /// His hand is out and stays there until the player hops back, or walks away from it.
    pub(crate) fn lesson_reach(&mut self, target: usize) {
        let far = (self.p[target].pos - self.r().pos).len() > 2.2;
        let r = self.rm();
        r.act_t = r.act_t.min(r.act_hit - 2.0 * TICK);
        r.vel = V2::ZERO;
        if far {
            r.go(Act::Move);
        }
    }

    /// Home by the lane with the fewest men in it.
    fn way_home(&self, at: V2) -> V2 {
        let line = self.side_line() - 0.5;
        let mut best = v2(-1.0, 0.0);
        let mut least = f32::MAX;
        for k in -5i32..=5 {
            let way = V2::from_yaw(PI + k as f32 * 0.22);
            let mut cost = k.abs() as f32 * 0.12;
            for i in self.defenders() {
                let d = &self.p[i];
                if !d.active() || matches!(d.act, Act::Down | Act::Rise) {
                    continue;
                }
                let gap = d.pos + d.vel * 0.25 - at;
                let along = gap.dot(way);
                if (0.0..4.0).contains(&along) {
                    cost += ramp((gap - way * along).len(), 1.7, 0.4) * (1.3 - along * 0.2);
                }
            }
            if (at + way * 1.5).z.abs() > line {
                cost += 1.0;
            }
            if cost < least {
                least = cost;
                best = way;
            }
        }
        best
    }

    /// Sees a tackle set after his own delay, then waits for the last honest moment.
    fn pilot_dodge(&mut self, mind: &Mind, dt: f32) -> Option<V2> {
        if self.pilot.dodge_at >= 0.0 {
            self.pilot.dodge_at -= dt;
            if self.pilot.dodge_at > 0.0 {
                return None;
            }
            self.pilot.dodge_at = -1.0;
            let r = self.r().pos;
            let from = usize::try_from(self.pilot.watch).map_or(r + v2(1.0, 0.0), |i| self.p[i].pos);
            let side = (r - from).norm_or(v2(-1.0, 0.0)).right();
            let open = v2(if self.pilot.stage == HOME { -1.0 } else { -0.3 }, -r.z * 0.2);
            return Some((if side.dot(open) < 0.0 { -side } else { side } * 0.9 + v2(-0.3, 0.0)).norm_or(side));
        }
        let Some(t) = self.incoming(1.0) else {
            self.pilot.watch = NOBODY;
            return None;
        };
        let d = &self.p[t.from];
        if self.pilot.watch == t.from as i8 || d.act == Act::Windup && d.act_t < mind.react as f32 * TICK {
            return None;
        }
        self.pilot.watch = t.from as i8;
        if self.rng.chance(mind.notice) {
            let slip = self.rng.signed() * mind.slack;
            self.pilot.dodge_at = (t.eta - 0.1 + slip).max(0.0);
        }
        None
    }
}
