//! season [matches] [raids]: whole matches, robots against robots and with one person playing both halves of his side's game.
use std::env::args;
use super_sim::kinds::*;
use super_sim::world::Sim;
use super_sim::{Config, tune::TICK};
use super_sim_tools::NOBODY;
use super_sim_tools::human::{Human, Style};

fn main() {
    let n: u32 = args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(100);
    let raids: u8 = args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(0);
    println!(
        "{:<8}{:<13}{:>6}{:>6}{:>12}{:>12}{:>6}{:>7}{:>7}{:>7}{:>7}{:>7}{:>7}{:>7}{:>7}",
        "level",
        "side 0",
        "us",
        "them",
        "p10-p90 us",
        "p10-p90 th",
        "win%",
        "min",
        "raid%",
        "tackle%",
        "empty%",
        "super",
        "s.tack",
        "allout",
        "unfin"
    );
    for (d, skill) in [
        (Difficulty::Easy, Skill::Basher),
        (Difficulty::Normal, Skill::Competent),
        (Difficulty::Hard, Skill::Expert),
    ] {
        for style in [
            None,
            Some(Style::First),
            Some(Style::Casual),
            Some(Style::Good),
        ] {
            let mut scores = [vec![], vec![]];
            let (mut ticks, mut wins, mut unfinished) = (0u64, 0, 0);
            let mut c = [0u32; 7];
            for seed in 0..n {
                let mut s = Sim::new(Config {
                    seed: seed * 31 + 7,
                    difficulty: d,
                    skill,
                    mode: Mode::Match,
                    defenders: 7,
                    raider_slot: 0,
                    raids,
                    powers: false,
                });
                let mut human = style.map(|k| Human::new(k, seed));
                let mut t = 0u64;
                while s.phase != Phase::Over && t < 60 * 60 * 60 {
                    let mut inputs = NOBODY;
                    if let Some(h) = &mut human {
                        let (who, input) = h.play(&s, 0);
                        inputs[who] = Some(input);
                    }
                    let before = s.out_count;
                    s.step(&inputs);
                    t += 1;
                    for e in &s.events[..s.event_count] {
                        if e.kind == EventKind::RaidEnd {
                            c[0] += 1;
                            c[match e.outcome {
                                Outcome::Escape => 1,
                                Outcome::Empty => 3,
                                _ => 2,
                            }] += 1;
                            c[4] += e.super_raid as u32;
                            c[5] += e.super_tackle as u32;
                            c[6] += (0..2).any(|i| before[i] > 3 && s.out_count[i] == 0) as u32;
                        }
                    }
                }
                unfinished += (s.phase != Phase::Over) as u32;
                ticks += t;
                wins += (s.score[0] > s.score[1]) as u32;
                scores[0].push(s.score[0]);
                scores[1].push(s.score[1]);
            }
            for v in &mut scores {
                v.sort_unstable();
            }
            let mean = |v: &[u8]| v.iter().map(|&x| x as f32).sum::<f32>() / n as f32;
            let span = |v: &[u8]| format!("{}-{}", v[n as usize / 10], v[n as usize * 9 / 10]);
            let share = |k: usize| 100.0 * c[k] as f32 / c[0] as f32;
            let each = |k: usize| c[k] as f32 / n as f32;
            println!(
                "{:<8}{:<13}{:>6.1}{:>6.1}{:>12}{:>12}{:>6.0}{:>7.1}{:>7.0}{:>7.0}{:>7.0}{:>7.1}{:>7.1}{:>7.1}{:>7}",
                d.name(),
                style.map_or("robots", |k| Style::NAMES[k as usize]),
                mean(&scores[0]),
                mean(&scores[1]),
                span(&scores[0]),
                span(&scores[1]),
                100.0 * wins as f32 / n as f32,
                ticks as f32 * TICK / 60.0 / n as f32,
                share(1),
                share(2),
                share(3),
                each(4),
                each(5),
                each(6),
                unfinished
            );
        }
    }
}
