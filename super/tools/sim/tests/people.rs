//! Any number of people, on either side or both, in one match.
use super_sim::Input;
use super_sim::kinds::*;
use super_sim::world::{PLAYERS, SNAPSHOT_MAX, Sim, TEAM};
use super_sim_tools::human::{Human, Style as Raids};
use super_sim_tools::keeper::{Guard, Keeper};
use super_sim_tools::{NOBODY, config, scripted, spread};

fn start(seed: u32) -> Sim {
    Sim::new(super_sim::Config {
        mode: Mode::Match,
        half: 45,
        skill: Skill::Competent,
        side: (seed % 2) as u8,
        ..config(seed, Difficulty::ALL[seed as usize % 3], 7)
    })
}

/// Two people face each other, then a whole side, then everybody.
fn crews() -> [Vec<usize>; 5] {
    [
        vec![3, 10],
        vec![1, 3],
        (7..14).collect(),
        vec![0, 1, 3, 5, 8, 10, 12],
        (0..PLAYERS).collect(),
    ]
}

fn hands(crew: &[usize], tick: u32, seed: u32) -> [Option<Input>; PLAYERS] {
    let mut inputs = NOBODY;
    for &i in crew {
        inputs[i] = Some(scripted(tick, seed * 31 + i as u32 * 7));
    }
    inputs
}

#[test]
fn any_crew_plays_a_whole_match_the_same_way_twice_and_through_a_save() {
    let mut buf = [0; SNAPSHOT_MAX];
    for crew in crews() {
        for seed in 1..=6 {
            let (mut a, mut b, mut spare) = (start(seed), start(seed), start(seed + 50));
            while a.phase != Phase::Over {
                assert!(a.tick < 60 * 60 * 14, "{crew:?} seed {seed} is stuck");
                let inputs = hands(&crew, a.tick, seed);
                a.step(&inputs);
                b.step(&inputs);
                // Every person is his own man, in every phase.
                assert!((0..PLAYERS).all(|i| a.p[i].human == crew.contains(&i)));
                if a.tick.is_multiple_of(83) {
                    let n = b.snapshot(&mut buf);
                    assert!(n > 0 && spare.restore(&buf[..n]));
                    std::mem::swap(&mut b, &mut spare);
                }
                assert_eq!(a.hash(), b.hash(), "{crew:?} seed {seed} tick {}", a.tick);
            }
            assert!(a.raid_no >= 4 && a.score != [0, 0], "{crew:?} seed {seed}");
        }
    }
}

#[test]
fn people_can_come_and_go() {
    for seed in 1..=12u32 {
        let mut s = start(seed);
        while s.phase != Phase::Over {
            assert!(s.tick < 60 * 60 * 14, "seed {seed} is stuck");
            let crew: Vec<usize> = (0..PLAYERS)
                .filter(|i| {
                    ((s.tick / 400).wrapping_mul(2654435761) >> (i + 8))
                        .wrapping_add(seed)
                        .is_multiple_of(2)
                })
                .collect();
            s.step(&hands(&crew, s.tick, seed));
        }
    }
}

/// Raids a person loses in a hundred to one or more people of a kind who defend.
fn duel(raider: Raids, guard: Guard, people: usize) -> f32 {
    const RAIDS: u32 = 400;
    let lost = spread(RAIDS, |k| {
        let mut s = Sim::new(config(k + 300, Difficulty::Normal, 7));
        let mut raids = Human::new(raider, k);
        let mut keepers: Vec<Keeper> = (0..people)
            .map(|n| Keeper::at(guard, TEAM + [3, 1, 5][n], k + n as u32 * 977))
            .collect();
        while !matches!(s.phase, Phase::Result | Phase::Over) {
            let mut inputs = NOBODY;
            inputs[s.raider as usize] = Some(raids.play(&s));
            for keeper in &mut keepers {
                let (i, input) = keeper.play(&s);
                inputs[i] = Some(input);
            }
            s.step(&inputs);
        }
        !matches!(s.outcome, Outcome::Escape | Outcome::Empty)
    });
    lost.iter().filter(|l| **l).count() as f32 * 100.0 / RAIDS as f32
}

#[test]
fn skill_counts_when_a_person_defends_against_a_person() {
    let [statue, decent, cutter] =
        [Guard::Statue, Guard::Decent, Guard::Cutter].map(|g| duel(Raids::Decent, g, 1));
    let three = duel(Raids::Decent, Guard::Cutter, 3);
    let sharp = duel(Raids::Expert, Guard::Cutter, 1);
    println!(
        "statue {statue:.0} decent {decent:.0} cutter {cutter:.0} three cutters {three:.0}, against an expert {sharp:.0}"
    );
    assert!(statue + 15.0 < decent && decent + 8.0 < cutter && sharp < cutter);
}
