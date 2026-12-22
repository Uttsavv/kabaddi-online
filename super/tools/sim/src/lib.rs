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
}

pub fn play(mut s: Sim) -> Tally {
    let mut t = Tally::default();
    let mut ticks = 0u32;
    while s.phase != Phase::Over && s.phase != Phase::Result {
        let before: [(Act, TackleKind); PLAYERS] =
            std::array::from_fn(|i| (s.p[i].act, s.p[i].tackle));
        s.step(&NOBODY);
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
        if s.r().act == Act::Struggle {
            t.held += TICK;
        }
        for e in &s.events[..s.event_count] {
            match e.kind {
                EventKind::Telegraph => {
                    t.threats += 1;
                    t.first_threat.get_or_insert(now);
                }
                EventKind::Grab => {
                    t.grabs += 1;
                    t.pile = t.pile.max(e.count);
                }
                EventKind::Phantom => t.phantoms += 1,
                EventKind::TackleMiss => t.misses += 1,
                EventKind::BreakFree => t.breaks += 1,
                EventKind::Burst => t.bursts += 1,
                EventKind::Strike => t.strikes += 1,
                EventKind::Awaken => t.awakens += 1,
                EventKind::Dodge | EventKind::LeapOver => t.dodges += 1,
                EventKind::RaidEnd => {
                    t.outcome = e.outcome;
                    t.points = e.count;
                    t.success = e.outcome == Outcome::Escape;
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
