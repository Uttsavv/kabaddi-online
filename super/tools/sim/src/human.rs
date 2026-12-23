//! People with two thumbs: they see late, misjudge distance, and know only what the bodies show.
use std::collections::VecDeque;
use super_sim::kinds::*;
use super_sim::math::{Rng, V2, ramp, v2};
use super_sim::tune::{T, TICK};
use super_sim::world::{Sim, World};

macro_rules! names {
    ($n:ident { $($v:ident = $s:literal),* $(,)? }) => {
        #[derive(Clone, Copy, PartialEq, Eq, Debug)]
        pub enum $n { $($v),* }
        impl $n {
            pub const ALL: &'static [$n] = &[$($n::$v),*];
            pub const NAMES: &'static [&'static str] = &[$($s),*];
        }
    };
}

names!(Style { Newcomer = "newcomer", Decent = "decent", Expert = "expert", Masher = "masher", Straight = "straight", Tourist = "tourist", Edger = "edger", Cornered = "cornered", Dawdler = "dawdler", Hands = "hands only", Bonus = "bonus", Dasher = "dasher", Rusher = "rusher" });

/// Which answers he knows; tests take one away to see what it was worth.
#[derive(Clone, Copy)]
pub struct Answers {
    pub feint: bool,
    pub dodge: bool,
    pub leave_edge: bool,
    pub go_early: bool,
    pub round: bool,
}

pub const ALL_ANSWERS: Answers = Answers {
    feint: true,
    dodge: true,
    leave_edge: true,
    go_early: true,
    round: true,
};

#[derive(Clone, Copy)]
struct Hands {
    /// Reaction in ticks.
    react: [f32; 2],
    /// Chance that he notices a tackle setting in time.
    notice: f32,
    /// Spread of his dodge around the right moment, in ticks.
    timing: f32,
    misjudge: f32,
    feints: f32,
    patience: [f32; 2],
    /// Chance to try a set man at full stretch, each time he could.
    gamble: f32,
    second: f32,
    /// How long after a touch he starts home.
    dawdle: [f32; 2],
    bonus: f32,
    mash: f32,
}

const NEWCOMER: Hands = Hands {
    react: [19.0, 23.0],
    notice: 0.5,
    timing: 8.0,
    misjudge: 0.3,
    feints: 0.45,
    patience: [8.0, 15.0],
    gamble: 0.5,
    second: 0.1,
    dawdle: [0.1, 0.5],
    bonus: 0.15,
    mash: 13.0,
};
const DECENT: Hands = Hands {
    react: [16.0, 20.0],
    notice: 0.75,
    timing: 5.0,
    misjudge: 0.15,
    feints: 0.85,
    patience: [10.0, 17.0],
    gamble: 0.2,
    second: 0.12,
    dawdle: [0.0, 0.2],
    bonus: 0.2,
    mash: 15.0,
};
const EXPERT: Hands = Hands {
    react: [15.0, 17.0],
    notice: 0.93,
    timing: 2.5,
    misjudge: 0.06,
    feints: 1.0,
    patience: [12.0, 20.0],
    gamble: 0.06,
    second: 0.18,
    dawdle: [0.0, 0.05],
    bonus: 0.25,
    mash: 17.0,
};

fn off_balance(old: &World, i: usize) -> bool {
    matches!(old.p[i].act, Act::Stagger | Act::Whiff)
}

const SEEN: usize = 32;

pub struct Human {
    style: Style,
    pub knows: Answers,
    hands: Hands,
    rng: Rng,
    seen: VecDeque<World>,
    react: usize,
    tick: u32,
    side: f32,
    patience: f32,
    wants_bonus: bool,
    eye: f32,
    touch_for: i32,
    dodge_for: i32,
    burst_for: i32,
    /// Ticks until the touch that a dash was for.
    strike_in: i32,
    prey: usize,
    dodge_in: i32,
    dodge_way: V2,
    noticed: [bool; 14],
    rest: i32,
    fake_rest: i32,
    leave_at: Option<u32>,
    stay: bool,
    sway: f32,
    point: V2,
    next_point: u32,
}

impl Human {
    pub fn new(style: Style, seed: u32) -> Human {
        let mut rng = Rng::new(seed.wrapping_mul(977) + 5);
        let hands = match style {
            Style::Newcomer => NEWCOMER,
            Style::Expert | Style::Dasher => EXPERT,
            _ => DECENT,
        };
        let mut knows = ALL_ANSWERS;
        match style {
            Style::Edger => knows.leave_edge = false,
            Style::Dawdler => knows.go_early = false,
            Style::Hands => knows.dodge = false,
            Style::Cornered => knows.feint = false,
            _ => {}
        }
        Human {
            style,
            knows,
            hands,
            seen: VecDeque::new(),
            react: rng.range(hands.react[0], hands.react[1]) as usize,
            tick: 0,
            side: if rng.chance(0.5) { 1.0 } else { -1.0 },
            patience: rng.range(hands.patience[0], hands.patience[1]),
            wants_bonus: style == Style::Bonus || rng.chance(hands.bonus),
            eye: 1.0 + rng.signed() * hands.misjudge,
            touch_for: 0,
            dodge_for: 0,
            burst_for: 0,
            strike_in: -1,
            prey: 0,
            dodge_in: -1,
            dodge_way: V2::ZERO,
            noticed: [false; 14],
            rest: 60,
            fake_rest: 100,
            leave_at: None,
            stay: rng.chance(hands.second),
            sway: rng.range(0.0, 6.0),
            point: V2::ZERO,
            next_point: 0,
            rng,
        }
    }

    /// One tick of raiding.
    pub fn play(&mut self, s: &Sim) -> Input {
        self.tick += 1;
        self.seen.push_back(s.w);
        if self.seen.len() > SEEN {
            self.seen.pop_front();
        }
        if s.phase != Phase::Raid {
            return Input::default();
        }
        let old = self.seen[self.seen.len() - 1 - self.react.min(self.seen.len() - 1)];
        self.rest -= 1;
        self.fake_rest -= 1;
        self.touch_for -= 1;
        self.dodge_for -= 1;
        self.burst_for -= 1;
        self.sway += TICK;
        let stick = match self.style {
            Style::Masher => self.mash(s),
            Style::Straight | Style::Rusher => self.straight(s),
            Style::Tourist => v2(if s.baulk { -1.0 } else { 1.0 }, 0.0),
            _ => self.think(s, &old),
        };
        // A thumb points in rough directions and does not change its mind sixty times a second.
        if self.tick >= self.next_point || stick.dot(self.point) < 0.0 {
            self.next_point = self.tick + self.rng.range(4.0, 9.0) as u32;
            let off = self.rng.signed() * 0.12;
            self.point = if stick.len() < 0.15 {
                V2::ZERO
            } else {
                V2::from_yaw(stick.yaw() + off) * stick.len().min(1.0)
            };
        }
        Input {
            stick: self.point,
            touch: self.touch_for > 0,
            dodge: self.dodge_for > 0,
            burst: self.burst_for > 0,
            awaken: self.style == Style::Dasher
                && s.tags == 0
                && s.baulk
                && s.time > 3.0
                && s.breath > 14.0,
        }
    }

    fn press_touch(&mut self, rest: f32) {
        if self.rest <= 0 {
            self.touch_for = 5;
            self.rest = (rest / TICK) as i32;
        }
    }

    fn held(&mut self, s: &Sim) -> Option<V2> {
        (s.r().act == Act::Struggle).then(|| {
            if self.rest <= 0 || self.rest > 40 {
                self.touch_for = 4;
                self.rest = self.hands.mash as i32 + self.rng.range(-2.0, 4.0) as i32;
            }
            v2(-1.0, 0.0)
        })
    }

    /// Both thumbs hammer the buttons while he wanders at the nearest man, then he remembers to go home.
    fn mash(&mut self, s: &Sim) -> V2 {
        if self.tick.is_multiple_of(11) {
            self.touch_for = 5;
        }
        if self.tick.is_multiple_of(29) {
            self.dodge_for = 5;
        }
        if s.r().act == Act::Struggle || s.tags > 0 || s.time > 14.0 {
            return v2(-1.0, 0.0);
        }
        self.nearest(s).map_or(v2(1.0, 0.0), |(i, _)| {
            (s.p[i].pos - s.r().pos).norm_or(V2::ZERO)
        })
    }

    /// Runs at the first man he sees, touches, runs back. No reading, no dodging.
    fn straight(&mut self, s: &Sim) -> V2 {
        if let Some(stick) = self.held(s) {
            return stick;
        }
        if s.tags > 0 || s.time > 14.0 {
            return v2(-1.0, 0.0);
        }
        let (i, dist) = self.nearest(s).unwrap_or((s.raider as usize, 9.0));
        if self.style == Style::Rusher && s.tick.is_multiple_of(40) {
            self.burst_for = 3;
        }
        if dist < T.touch_range {
            self.press_touch(0.6);
        }
        (s.p[i].pos - s.r().pos).norm_or(v2(1.0, 0.0))
    }

    fn nearest(&self, w: &World) -> Option<(usize, f32)> {
        w.defenders()
            .filter(|&i| w.p[i].active())
            .map(|i| (i, (w.p[i].pos - w.r().pos).len()))
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    fn think(&mut self, s: &Sim, old: &World) -> V2 {
        if let Some(stick) = self.held(s) {
            self.dodge_in = -1;
            return stick;
        }
        let me = s.r().pos;
        self.watch(s, old);
        if self.dodge_in >= 0 {
            self.dodge_in -= 1;
            if self.dodge_in < 0 {
                self.dodge_for = 5;
            }
            if self.dodge_in < 6 {
                self.next_point = 0;
                return self.dodge_way;
            }
        }
        let gone = s.time > self.patience && (s.baulk && !s.do_or_die || s.stake() > 0)
            || s.breath < me.x / 3.0 + 3.0;
        let owed = s.tags > 0 || s.bonus;
        if (owed || gone) && self.leave_at.is_none() {
            let wait = self.hands.dawdle;
            let wait = if self.knows.go_early {
                self.rng.range(wait[0], wait[1])
            } else {
                1.1
            };
            self.leave_at =
                Some(self.tick + ((wait + self.react as f32 * TICK * 0.5) / TICK) as u32);
        }
        if let Some(at) = self.leave_at
            && self.tick >= at
            && (gone || !self.stay || s.tags > 1 || s.time > self.patience * 0.8)
        {
            return self.home(old, me);
        }
        self.probe(s, old, me)
    }

    fn probe(&mut self, s: &Sim, old: &World, me: V2) -> V2 {
        if self.strike_in >= 0 {
            self.strike_in -= 1;
            self.next_point = 0;
            if self.strike_in <= 0 {
                self.touch_for = 4;
            }
            return (s.p[self.prey].pos - me).norm_or(V2::ZERO);
        }
        let near = self.nearest(old);
        // Out of nowhere at a man a dash away, while the legs are there for it.
        if self.style == Style::Dasher
            && let Some((i, dist)) = near
            && (T.touch_range + 0.3..T.touch_range + 1.8).contains(&dist)
            && s.baulk
            && s.r().stamina > 0.6
            && self.rng.chance(self.dare(old, i))
        {
            self.prey = i;
            self.burst_for = 3;
            self.next_point = 0;
            let to = (s.p[i].pos - me).norm_or(V2::ZERO);
            if !off_balance(old, i) {
                // He draws the set man out and is not there when he comes.
                self.dodge_in = 9 + (self.rng.signed() * self.hands.timing * 0.6) as i32;
                self.dodge_way = to.right() * -me.z.signum() * to.right().z.signum();
                return to;
            }
            self.strike_in = ((dist - T.touch_range) / 9.6 / TICK) as i32 + 2;
            self.next_point = 0;
            return (s.p[i].pos - me).norm_or(V2::ZERO);
        }
        // Somebody fell for it: take him before he has his feet back.
        let lured = old
            .defenders()
            .filter(|&i| {
                old.p[i].active()
                    && if self.style == Style::Dasher {
                        off_balance(old, i)
                    } else {
                        old.p[i].act == Act::Stagger
                    }
            })
            .min_by(|&a, &b| {
                let d = |i: usize| (old.p[i].pos - me).len();
                d(a).total_cmp(&d(b))
            });
        if let Some(i) = lured.filter(|&i| (old.p[i].pos - me).len() < 2.4) {
            let gap = s.p[i].pos - me;
            if gap.len() < T.touch_range * self.eye.min(1.0) {
                self.press_touch(0.7);
            }
            return gap.norm_or(V2::ZERO);
        }
        if self.rest <= 0
            && let Some((i, dist)) = near
        {
            // The marker at a man's feet tells him who is in reach now.
            let mark = usize::try_from(old.mark_now()).ok();
            if mark.is_some_and(|t| old.opening(t) > 0.8)
                || mark.is_some() && self.rng.chance(self.hands.gamble * 0.08)
            {
                self.press_touch(1.0);
                return (old.p[i].pos - me).norm_or(V2::ZERO);
            }
            if mark.is_none() && dist < 3.1 * self.eye {
                if self.knows.feint
                    && self.fake_rest <= 0
                    && self.rng.chance(self.hands.feints * 0.04)
                {
                    self.fake_rest = (self.rng.range(1.8, 3.4) / TICK) as i32;
                    self.press_touch(0.3);
                    return V2::ZERO;
                }
                if self.rng.chance(0.006) {
                    self.side = -self.side;
                }
            }
        }
        let line = s.side_line();
        let mut wide = self.side * 1.8 + (self.sway * 1.1).sin() * 1.3;
        if !self.knows.leave_edge {
            wide = self.side * (line - 0.6);
        }
        // Two men coming hand in hand while he is out wide: he cuts inside before they are across.
        let chain = old.defenders().any(|i| {
            old.p[i].link >= 0 && old.p[i].role.inner() && (old.p[i].pos - old.r().pos).len() < 2.3
        });
        if self.knows.leave_edge && chain && me.z.abs() > 2.3 {
            self.side = -me.z.signum();
            return v2(-0.5, -me.z.signum() * 0.9);
        }
        let mut deep = if s.baulk {
            4.3 + (self.sway * 0.8).sin() * 0.6
        } else {
            5.0
        };
        if self.wants_bonus && s.bonus_open && s.time > 3.0 && !s.bonus && s.time < 12.0 {
            deep = 6.5;
        }
        ((v2(deep, wide) - me) * 1.3).clamp_len(1.0)
    }

    /// He goes at once for a man off balance and seldom at a set one.
    fn dare(&self, old: &World, i: usize) -> f32 {
        if off_balance(old, i) { 0.5 } else { 0.003 }
    }

    /// Home by the emptiest lane he can see, or straight back if he does not know better.
    fn home(&mut self, old: &World, me: V2) -> V2 {
        if !self.knows.round {
            return v2(-1.0, 0.0);
        }
        let line = old.side_line() - 0.4;
        let cost = |k: i32| {
            let way = V2::from_yaw(std::f32::consts::PI + k as f32 * 0.25);
            let mut c = k.abs() as f32 * 0.14
                + if (me + way * 1.5).z.abs() > line {
                    1.0
                } else {
                    0.0
                };
            for i in old
                .defenders()
                .filter(|&i| old.p[i].active() && !matches!(old.p[i].act, Act::Down | Act::Rise))
            {
                let gap = old.p[i].pos + old.p[i].vel * 0.3 - me;
                let along = gap.dot(way);
                if (0.0..3.5).contains(&along) {
                    c += ramp((gap - way * along).len(), 1.7, 0.4) * (1.3 - along * 0.2);
                }
            }
            c
        };
        let k = (-5..=5)
            .min_by(|&a, &b| cost(a).total_cmp(&cost(b)))
            .unwrap_or(0);
        V2::from_yaw(std::f32::consts::PI + k as f32 * 0.25)
    }

    fn watch(&mut self, s: &Sim, old: &World) {
        for i in s.defenders() {
            let d = &old.p[i];
            if !matches!(d.act, Act::Windup | Act::Tackle) || (d.pos - old.r().pos).len() > 3.4 {
                self.noticed[i] = false;
                continue;
            }
            if self.noticed[i] || self.dodge_in >= 0 {
                continue;
            }
            self.noticed[i] = true;
            if !self.knows.dodge || !self.rng.chance(self.hands.notice) {
                continue;
            }
            // He has learnt the beat: hands drop, then the man comes. He goes as the man leaves the ground.
            let left = if d.act == Act::Windup {
                (d.act_span - d.act_t) / TICK - self.react as f32
            } else {
                0.0
            };
            let wait = left + 3.0 + (self.rng.signed() + self.rng.signed()) * self.hands.timing;
            self.dodge_in = wait.max(0.0) as i32;
            let away = (s.r().pos - d.pos).norm_or(v2(-1.0, 0.0));
            let side = away.right();
            let open = v2(
                if self.leave_at.is_some() { -1.0 } else { -0.4 },
                -s.r().pos.z * 0.25,
            );
            let side = if side.dot(open) < 0.0 { -side } else { side };
            self.dodge_way = if self.leave_at.is_some() {
                (side * 0.9 + v2(-0.6, 0.0)).norm_or(side)
            } else {
                side
            };
        }
    }
}
