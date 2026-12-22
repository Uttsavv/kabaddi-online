pub mod human;
pub mod keeper;

use human::Human;
use keeper::{Guard, Keeper};
use super_sim::kinds::*;
use super_sim::math::v2;
use super_sim::world::{PLAYERS, Sim};
use super_sim::{Config, Difficulty};

pub const NOBODY: [Option<Input>; PLAYERS] = [None; PLAYERS];

/// The first `men` to stay on as a team thins out: corners last.
pub fn mat(men: usize) -> u8 {
    [0usize, 6, 3, 1, 5, 2, 4][..men]
        .iter()
        .fold(0, |m, s| m | 1 << s)
}

pub fn config(seed: u32, difficulty: Difficulty, men: usize) -> Config {
    Config {
        seed,
        difficulty,
        skill: Skill::Expert,
        mat: [0x7f, mat(men)],
        ..Config::default()
    }
}

pub fn raid(seed: u32, difficulty: Difficulty, men: usize) -> Sim {
    Sim::new(config(seed, difficulty, men))
}

/// Meaningless but varied hands on the controls.
pub fn scripted(tick: u32, k: u32) -> Input {
    let n = (tick >> 3).wrapping_mul(2654435761).wrapping_add(k);
    let axis = |s: u32| ((n >> s) % 5) as f32 / 2.0 - 1.0;
    Input {
        stick: v2(axis(3), axis(9)),
        touch: (n >> 13).is_multiple_of(3),
        dodge: (n >> 17).is_multiple_of(7),
    }
}

/// Runs `f` for every seed from 1 to `n` on a few cores, in order.
pub fn spread<R: Send>(n: u32, f: impl Fn(u32) -> R + Sync) -> Vec<R> {
    const CORES: u32 = 3;
    let part = n.div_ceil(CORES).max(1);
    std::thread::scope(|s| {
        let f = &f;
        let work: Vec<_> = (0..CORES)
            .map(|c| {
                s.spawn(move || {
                    (c * part + 1..=((c + 1) * part).min(n))
                        .map(f)
                        .collect::<Vec<R>>()
                })
            })
            .collect();
        work.into_iter()
            .flat_map(|w| w.join().expect("a raid panicked"))
            .collect()
    })
}

pub fn named<T: Copy>(all: &[T], names: &[&str], word: &str) -> Option<T> {
    names.iter().position(|n| *n == word).map(|i| all[i])
}

#[derive(Default, Clone, Debug)]
pub struct Tally {
    pub outcome: Outcome,
    pub points: u8,
    pub hands: u8,
    pub seconds: f32,
    pub feints: u32,
    pub lured: u32,
    pub tackles: u32,
    pub misses: u32,
    pub grabs: u32,
    pub breaks: u32,
    pub perfects: u32,
    pub dodges: u32,
    pub bonus: bool,
    pub super_raid: bool,
    pub plays: Vec<Play>,
    /// The play they were in when he was first held.
    pub fell_to: Option<Play>,
    /// Ticks from the tell to the hands landing.
    pub tells: Vec<u32>,
    /// Each tackle a person went for on a free raider: the odds it had, and whether it held.
    pub tries: Vec<(f32, bool)>,
}

impl Tally {
    pub fn scored(&self) -> bool {
        self.outcome == Outcome::Escape
    }
    pub fn lost(&self) -> bool {
        !matches!(self.outcome, Outcome::Escape | Outcome::Empty)
    }
}

/// Plays one raid to its end, with a person's hands on the raider if given.
pub fn play(s: Sim, mut hands: Option<&mut Human>) -> Tally {
    run(s, &mut |s, inputs| {
        if let Some(h) = &mut hands {
            inputs[s.raider as usize] = Some(h.play(s));
        }
    })
}

/// One raid by a robot against a person's defence.
pub fn defend(seed: u32, difficulty: Difficulty, men: usize, style: Style, guard: Guard) -> Tally {
    let skill = [Skill::Rookie, Skill::Competent, Skill::Expert][difficulty as usize];
    let s = Sim::new(Config {
        style,
        skill,
        side: 0,
        mat: [0x7f, mat(men)],
        ..config(seed, difficulty, men)
    });
    let mut keeper = Keeper::new(guard, 1, seed);
    run(s, &mut |s, inputs| {
        let (i, input) = keeper.play(s);
        inputs[i] = Some(input);
    })
}

pub struct Record {
    pub score: [u8; 2],
    pub raids: u8,
    pub ticks: u32,
    pub all_outs: u32,
}

/// A whole match on the clock, with whatever hands are on the controls.
pub fn full_match(
    seed: u32,
    difficulty: Difficulty,
    half: u16,
    hands: &mut dyn FnMut(&Sim, &mut [Option<Input>; PLAYERS]),
) -> Record {
    let skill = [Skill::Rookie, Skill::Competent, Skill::Expert][difficulty as usize];
    let mut s = Sim::new(Config {
        mode: Mode::Match,
        half,
        skill,
        captain: [4, 0],
        side: (seed % 2) as u8,
        ..config(seed, difficulty, 7)
    });
    let mut all_outs = 0;
    // Longer than any match can last: two halves, the last raid of each, the breaks and every extra raid.
    let limit = (half as u32 * 2 * 4 + 1200) * 60;
    while s.phase != Phase::Over {
        assert!(
            s.tick < limit,
            "seed {seed} is stuck: raid {} {:?} {:?} clock {} breath {}",
            s.raid_no,
            s.phase,
            s.r(),
            s.clock,
            s.breath
        );
        let mut inputs = NOBODY;
        hands(&s, &mut inputs);
        let before = s.out_count;
        s.step(&inputs);
        all_outs += (0..2)
            .filter(|&k| before[k] >= 5 && s.out_count[k] == 0)
            .count() as u32;
    }
    Record {
        score: s.score,
        raids: s.raid_no,
        ticks: s.tick,
        all_outs,
    }
}

fn run(mut s: Sim, hands: &mut dyn FnMut(&Sim, &mut [Option<Input>; PLAYERS])) -> Tally {
    let mut t = Tally::default();
    let mut told = [0u32; PLAYERS];
    let mut start = 0;
    let mut going = -1;
    while !matches!(s.phase, Phase::Over | Phase::Result) {
        let mut inputs = NOBODY;
        hands(&s, &mut inputs);
        let play = s.squad.play;
        let free = s.r().act != Act::Struggle;
        let off: [bool; PLAYERS] = std::array::from_fn(|i| s.p[i].act == Act::Stagger);
        s.step(&inputs);
        if s.phase == Phase::Intro {
            start = s.tick;
        }
        t.lured += (0..PLAYERS)
            .filter(|&i| !off[i] && s.p[i].act == Act::Stagger)
            .count() as u32;
        for e in &s.events[..s.event_count] {
            match e.kind {
                EventKind::Feint => t.feints += 1,
                EventKind::Telegraph => {
                    t.tackles += 1;
                    told[e.actor as usize] = s.tick;
                    let p = &s.p[e.actor as usize];
                    if p.human && free && p.act == Act::Windup {
                        t.tries.push((p.odds, false));
                        going = e.actor;
                    }
                }
                EventKind::TackleMiss => t.misses += 1,
                EventKind::Grab => {
                    t.grabs += 1;
                    t.fell_to.get_or_insert(play);
                    if going == e.actor
                        && let Some(last) = t.tries.last_mut()
                    {
                        last.1 = true;
                    }
                    if free {
                        t.tells.push(s.tick - told[e.actor as usize]);
                    }
                }
                EventKind::BreakFree => t.breaks += 1,
                EventKind::Perfect => t.perfects += 1,
                EventKind::Dodge | EventKind::LeapOver | EventKind::Dubki => t.dodges += 1,
                EventKind::Play => t.plays.push(e.play),
                EventKind::RaidEnd => {
                    t.outcome = e.outcome;
                    t.points = e.count;
                    t.super_raid = e.super_raid;
                }
                _ => {}
            }
        }
    }
    t.hands = s.hands;
    t.bonus = s.bonus;
    t.seconds = (s.tick - start) as f32 / 60.0;
    t
}
