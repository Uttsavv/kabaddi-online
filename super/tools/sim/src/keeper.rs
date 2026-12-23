//! People who defend: they see late, know only what the mat shows them, and steer one man at a time.
use crate::human::Human;
use std::collections::VecDeque;
use super_sim::kinds::*;
use super_sim::math::{Rng, V2, v2};
use super_sim::tune::TICK;
use super_sim::world::{PLAYERS, Sim, TEAM, World};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Guard {
    Newcomer,
    Decent,
    Expert,
    /// Runs at the raider and hammers the button.
    Masher,
    /// Goes the moment he is near enough, whatever the ring says.
    Rash,
    /// Never touches the controls.
    Statue,
}

impl Guard {
    pub const ALL: [(Guard, &'static str); 6] = [
        (Guard::Newcomer, "newcomer"),
        (Guard::Decent, "decent"),
        (Guard::Expert, "expert"),
        (Guard::Masher, "masher"),
        (Guard::Rash, "rash"),
        (Guard::Statue, "statue"),
    ];
}

#[derive(Clone, Copy)]
struct Eyes {
    react: [f32; 2],
    /// Odds he wants to see before he goes, somewhere in this range each raid: a newcomer has not settled what the ring is telling him.
    sure: [f32; 2],
    /// How far round to the raider's blind side he works.
    round: f32,
    /// Chance that he gets out when he is in reach of a hand.
    wary: f32,
    /// How far from the raider he likes to stand.
    keep: f32,
    /// Chance in a second to swap to a man in a better place.
    swap: f32,
}

const NEWCOMER: Eyes = Eyes {
    react: [19.0, 24.0],
    sure: [0.05, 0.45],
    round: 0.2,
    wary: 0.35,
    keep: 1.95,
    swap: 0.2,
};
const DECENT: Eyes = Eyes {
    react: [16.0, 20.0],
    sure: [0.45, 0.55],
    round: 0.6,
    wary: 0.65,
    keep: 2.05,
    swap: 0.7,
};
const EXPERT: Eyes = Eyes {
    react: [14.0, 16.0],
    sure: [0.5, 0.54],
    round: 0.5,
    wary: 0.9,
    keep: 2.0,
    swap: 1.2,
};

pub struct Keeper {
    style: Guard,
    eyes: Eyes,
    rng: Rng,
    react: usize,
    seen: VecDeque<World>,
    seat: i8,
    own: i8,
    raid: u8,
    rest: i32,
    touch_for: i32,
    dodge_for: i32,
    warned: bool,
    sure: f32,
    tick: u32,
}

impl Keeper {
    pub fn new(style: Guard, side: u8, seed: u32) -> Keeper {
        let mut rng = Rng::new(seed.wrapping_mul(1301) + 11);
        let eyes = match style {
            Guard::Newcomer => NEWCOMER,
            Guard::Expert => EXPERT,
            _ => DECENT,
        };
        let own = (side as usize * TEAM + 3) as i8;
        Keeper {
            style,
            eyes,
            react: rng.range(eyes.react[0], eyes.react[1]) as usize,
            rng,
            seen: VecDeque::new(),
            seat: own,
            own,
            raid: 0,
            rest: 0,
            touch_for: 0,
            dodge_for: 0,
            warned: false,
            sure: 0.0,
            tick: 0,
        }
    }

    /// Which man he steers and what he does with him.
    pub fn play(&mut self, s: &Sim) -> (usize, Input) {
        self.tick += 1;
        let side = (self.own as usize / TEAM) as u8;
        if self.raid != s.raid_no {
            self.raid = s.raid_no;
            self.seat = self.own;
            self.seen.clear();
            self.sure = self.rng.range(self.eyes.sure[0], self.eyes.sure[1]);
        }
        self.seat = s.best_placed(side, self.seat);
        self.seen.push_back(s.w);
        if self.seen.len() > 32 {
            self.seen.pop_front();
        }
        let old = self.seen[self.seen.len() - 1 - self.react.min(self.seen.len() - 1)];
        self.rest -= 1;
        self.touch_for -= 1;
        self.dodge_for -= 1;
        if s.phase != Phase::Raid || self.style == Guard::Statue {
            return (self.seat as usize, Input::default());
        }
        let stick = match self.style {
            Guard::Masher => {
                if self.tick.is_multiple_of(11) {
                    self.touch_for = 4;
                }
                (s.r().pos - s.p[self.seat as usize].pos).norm_or(V2::ZERO)
            }
            _ => self.think(s, &old),
        };
        (
            self.seat as usize,
            Input {
                stick,
                touch: self.touch_for > 0,
                dodge: self.dodge_for > 0,
                ..Input::default()
            },
        )
    }

    fn press(&mut self, rest: f32) {
        if self.rest <= 0 {
            self.touch_for = 4;
            self.rest = (rest / TICK) as i32;
        }
    }

    fn think(&mut self, s: &Sim, old: &World) -> V2 {
        let i = self.seat as usize;
        let me = s.p[i].pos;
        let gap = old.r().pos - me;
        let dist = gap.len();
        let held = old.r().act == Act::Struggle;
        if s.p[i].act == Act::Hold {
            self.press(0.17);
            return V2::ZERO;
        }
        let odds = old.hold_odds(i);
        if held {
            if odds > 0.5 {
                self.press(0.5);
            }
            return gap.norm_or(V2::ZERO);
        }
        if self.style == Guard::Rash {
            if odds > 0.05 && dist < 2.4 {
                self.press(0.6);
            }
            return gap.norm_or(V2::ZERO);
        }
        if let Some(other) = s.relief(self.own as u8 / TEAM as u8, self.seat)
            && s.p[i].act == Act::Move
            && (s.p[other as usize].pos - old.r().pos).len() + 1.2 < dist
            && self.rng.chance(self.eyes.swap * TICK)
        {
            self.seat = other;
            return V2::ZERO;
        }
        let owed = old.stake() > 0;
        let short = old.breath < 7.0;
        let sure = self.sure - if owed { 0.15 } else { 0.0 } - if short { 0.1 } else { 0.0 };
        if odds > sure && self.rng.chance(0.25) {
            self.press(0.8);
            return gap.norm_or(V2::ZERO);
        }
        // Hopping from every step he takes is a beginner's habit: he hops when the man really comes at him.
        let near = old.mark_now() == i as i8
            && old.r().vel.dot(-gap.norm_or(V2::ZERO))
                > if self.style == Guard::Expert {
                    0.8
                } else {
                    -9.0
                };
        if near && !self.warned && self.rng.chance(self.eyes.wary) {
            self.dodge_for = 4;
        }
        self.warned = near;
        if owed && old.r().vel.x < 0.5 {
            // Across his way home, a step ahead of him.
            return (v2(old.r().pos.x - 1.2, old.r().pos.z) + old.r().vel * 0.4 - me)
                .clamp_len(1.0);
        }
        let keep = self.eyes.keep;
        if dist < keep {
            return -gap.norm_or(v2(-1.0, 0.0));
        }
        let post = old.p[i].brain.post;
        // From his place he drifts a step toward the raider and round to the side he is not looking at.
        let round = if old.r().facing().right().dot(-gap) > 0.0 {
            old.r().facing().right()
        } else {
            -old.r().facing().right()
        };
        let to = old.r().pos - gap.norm_or(v2(1.0, 0.0)) * (keep + 0.1) + round * self.eyes.round;
        let to = if dist < 3.8 { to } else { post.lerp(to, 0.35) };
        ((to - me) * 1.5).clamp_len(1.0)
    }
}

/// One person for a whole match: he raids with one pair of thumbs and defends with the other.
pub struct Fan {
    side: u8,
    raids: crate::human::Style,
    guard: Keeper,
    raider: Option<(u8, Human)>,
    seed: u32,
}

impl Fan {
    pub fn new(side: u8, raids: crate::human::Style, guards: Guard, seed: u32) -> Fan {
        Fan {
            side,
            raids,
            guard: Keeper::new(guards, side, seed),
            raider: None,
            seed,
        }
    }
    pub fn play(&mut self, s: &Sim, inputs: &mut [Option<Input>; PLAYERS]) {
        if s.raiding == self.side {
            if self.raider.as_ref().is_none_or(|r| r.0 != s.raid_no) {
                self.raider = Some((
                    s.raid_no,
                    Human::new(
                        self.raids,
                        self.seed.wrapping_mul(131).wrapping_add(s.raid_no as u32),
                    ),
                ));
            }
            if let Some((_, h)) = &mut self.raider {
                inputs[s.raider as usize] = Some(h.play(s));
            }
        } else {
            let (i, input) = self.guard.play(s);
            inputs[i] = Some(input);
        }
        // They think in the raid's own directions, and the match wants the court's.
        if s.mirrored() {
            for input in inputs.iter_mut().flatten() {
                input.stick = -input.stick;
            }
        }
    }
}
