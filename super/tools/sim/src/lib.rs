pub mod human;

use human::Human;
use super_sim::kinds::*;
use super_sim::world::{PLAYERS, Sim};
use super_sim::{Config, tune::TICK};

pub const NOBODY: [Option<Input>; PLAYERS] = [None; PLAYERS];

pub fn raid(seed: u32, difficulty: Difficulty, skill: Skill, defenders: u8) -> Sim {
    Sim::new(Config {
        seed,
        difficulty,
        skill,
        mode: Mode::Raid,
        defenders,
        raider_slot: 1,
        raids: 0,
        powers: false,
    })
}

pub fn named<T: Copy>(all: &[T], names: &[&str], word: &str) -> Option<T> {
    names.iter().position(|n| *n == word).map(|i| all[i])
}

#[derive(Default, Clone, Debug)]
pub struct Tally {
    pub outcome: Outcome,
    pub success: bool,
    pub points: u8,
    pub tags: u8,
    pub seconds: f32,
    pub first_threat: Option<f32>,
    pub threats: u32,
    pub first_tackle: Option<f32>,
    pub grabs: u32,
    pub phantoms: u32,
    pub misses: u32,
    pub breaks: u32,
    pub bursts: u32,
    pub awakens: u32,
    pub held: f32,
    pub multi: bool,
    pub dodges: u32,
    pub pile: u8,
    pub strikes: u32,
    pub ends: [[u32; 5]; 5],
    pub super_tackle: bool,
    pub bonus: bool,
    /// Longest stretch in their half with nobody threatening him.
    pub quiet: f32,
    /// Seconds with danger low, middling and high.
    pub calm: [f32; 3],
    /// Danger a tenth of a second before each grab.
    pub spike: Vec<f32>,
    pub warned: f32,
    /// Real ticks from the tell to the hand landing, per grab on a free raider.
    pub tells: Vec<u32>,
    pub empty: bool,
    pub last_stand: bool,
    /// Touches by brush, tap and dash.
    pub by: [u32; 3],
    /// Taps thrown and slipped.
    pub taps: u32,
}

pub fn play(s: Sim) -> Tally {
    play_with(s, None)
}

/// Plays a raid out, with a person's hands on one side if given.
pub fn play_with(mut s: Sim, mut hands: Option<(Human, u8)>) -> Tally {
    let mut danger = [0.0f32; 8];
    let mut told = [0u32; PLAYERS];
    let mut lull = 0.0;
    let mut t = Tally::default();
    let mut ticks = 0u32;
    while s.phase != Phase::Over && s.phase != Phase::Result {
        let before: [(Act, TackleKind); PLAYERS] =
            std::array::from_fn(|i| (s.p[i].act, s.p[i].tackle));
        let mut inputs = NOBODY;
        if let Some((h, side)) = &mut hands {
            let (who, input) = h.play(&s, *side);
            inputs[who] = Some(input);
        }
        let was_free = s.r().act != Act::Struggle;
        s.step(&inputs);
        if s.phase == Phase::Raid && s.p.iter().any(|p| p.act == Act::Tackle) {
            t.first_tackle.get_or_insert(ticks as f32 * TICK);
        }
        for (i, (act, kind)) in before.into_iter().enumerate() {
            let end = match (act, s.p[i].act) {
                (Act::Windup, Act::Blown) => 0,
                (Act::Windup, Act::Dodge) => 1,
                (Act::Tackle, Act::Hold) => 2,
                (Act::Tackle, Act::Whiff) => 3,
                (Act::Tackle, Act::Blown) => 4,
                _ => continue,
            };
            t.ends[kind as usize][end] += 1;
        }
        if s.phase == Phase::Intro {
            continue;
        }
        ticks += 1;
        let now = ticks as f32 * TICK;
        let pressed = s.r().act == Act::Struggle
            || s.defenders().any(|i| {
                let p = &s.p[i];
                matches!(p.act, Act::Windup | Act::Tackle)
                    || p.active()
                        && matches!(p.brain.plan, Plan::Close | Plan::Feint)
                        && p.brain.delay <= 0.0
            });
        lull = if pressed || s.r().pos.x < 1.0 || s.phase != Phase::Raid {
            0.0
        } else {
            lull + TICK
        };
        t.quiet = t.quiet.max(lull);
        if s.phase == Phase::Raid {
            t.calm[if s.danger < 0.25 {
                0
            } else if s.danger < 0.6 {
                1
            } else {
                2
            }] += TICK;
            if s.threat != super_sim::math::V2::ZERO {
                t.warned += TICK;
            }
        }
        danger.rotate_right(1);
        danger[0] = s.danger;
        t.last_stand |= s.stood;
        if s.r().act == Act::Struggle {
            t.held += TICK;
        }
        for e in &s.events[..s.event_count] {
            match e.kind {
                EventKind::Telegraph => {
                    t.threats += 1;
                    told[e.actor as usize] = ticks;
                    t.first_threat.get_or_insert(now);
                }
                EventKind::Grab => {
                    t.grabs += 1;
                    if was_free {
                        t.spike.push(danger[6]);
                        t.tells.push(ticks - told[e.actor as usize]);
                    }
                    t.pile = t.pile.max(e.count);
                }
                EventKind::Phantom => t.phantoms += 1,
                EventKind::TackleMiss => t.misses += 1,
                EventKind::BreakFree => t.breaks += 1,
                EventKind::Burst => t.bursts += 1,
                EventKind::Strike => {
                    t.strikes += 1;
                    t.taps += (s.r().charge == 0.0) as u32;
                }
                EventKind::Tag => {
                    t.by[if e.power < 0.2 {
                        0
                    } else if s.r().charge > 0.0 {
                        2
                    } else {
                        1
                    }] += 1
                }
                EventKind::Awaken => t.awakens += 1,
                EventKind::Dodge | EventKind::LeapOver => t.dodges += 1,
                EventKind::RaidEnd => {
                    t.outcome = e.outcome;
                    t.points = e.count;
                    t.success = e.outcome == Outcome::Escape;
                    t.super_tackle = e.super_tackle;
                    t.empty = e.outcome == Outcome::Empty;
                }
                _ => {}
            }
        }
    }
    t.tags = s.tags;
    t.seconds = ticks as f32 * TICK;
    t
}

/// Meaningless but varied hands on the controls.
pub fn scripted(tick: u32, k: u32) -> Input {
    let n = (tick >> 3).wrapping_mul(2654435761).wrapping_add(k);
    let axis = |s: u32| ((n >> s) % 5) as f32 / 2.0 - 1.0;
    Input {
        stick: super_sim::math::v2(axis(3), axis(9)),
        attack: (n >> 13).is_multiple_of(3),
        evade: (n >> 17).is_multiple_of(7),
        awaken: (n >> 20).is_multiple_of(5),
    }
}
