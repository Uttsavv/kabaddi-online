use std::env::args;
use super_sim::kinds::*;
use super_sim_tools::{Tally, play, raid};

mod people;

fn main() {
    if args().nth(1).as_deref() == Some("people") {
        people::table(args().nth(2).and_then(|s| s.parse().ok()).unwrap_or(1000));
        return;
    }
    let n: u32 = args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(2000);
    println!(
        "{:<8}{:<11}{:>7}{:>6}{:>6}{:>6}{:>6}{:>6} |{:>6}{:>6}{:>6}{:>7}{:>7} |{:>6}{:>6}{:>6}{:>6}{:>6}{:>6}{:>6}{:>6}{:>7}{:>6}",
        "level",
        "raider",
        "home%",
        "tags",
        "caught",
        "breath",
        "out",
        "empty",
        "p10 s",
        "med s",
        "p90 s",
        "threat",
        "commit",
        "windup",
        "grabs",
        "phant",
        "dodge",
        "break",
        "burst",
        "awake",
        "held",
        "dull%",
        "strike"
    );
    for (d, level) in Difficulty::ALL.iter().zip(Difficulty::NAMES) {
        for (k, skill) in Skill::ALL.iter().zip(Skill::NAMES) {
            let all: Vec<Tally> = (0..n)
                .map(|seed| play(raid(seed * 7 + 1, *d, *k, 7)))
                .collect();
            let pct = |f: &dyn Fn(&Tally) -> bool| {
                100.0 * all.iter().filter(|t| f(t)).count() as f32 / n as f32
            };
            let avg = |f: &dyn Fn(&Tally) -> f32| all.iter().map(f).sum::<f32>() / n as f32;
            let at = |f: &dyn Fn(&Tally) -> f32, q: f32| {
                let mut v: Vec<f32> = all.iter().map(f).collect();
                v.sort_by(f32::total_cmp);
                v[((n - 1) as f32 * q) as usize]
            };
            let first = |t: &Tally| t.first_threat.unwrap_or(99.0);
            println!(
                "{level:<8}{skill:<11}{:>7.1}{:>6.2}{:>6.1}{:>6.1}{:>6.1}{:>6.1} |{:>6.1}{:>6.1}{:>6.1}{:>7.2}{:>7.1} |{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>7.1}{:>6.2}",
                pct(&|t| t.success),
                avg(&|t| t.tags as f32),
                pct(&|t| t.outcome == Outcome::Caught),
                pct(&|t| t.outcome == Outcome::Breathless),
                pct(&|t| t.outcome == Outcome::Out),
                pct(&|t| t.outcome == Outcome::Empty),
                at(&|t| t.seconds, 0.1),
                at(&|t| t.seconds, 0.5),
                at(&|t| t.seconds, 0.9),
                at(&first, 0.5),
                at(&|t| t.first_tackle.unwrap_or(99.0), 0.5),
                avg(&|t| t.threats as f32),
                avg(&|t| t.grabs as f32),
                avg(&|t| t.phantoms as f32),
                avg(&|t| t.dodges as f32),
                avg(&|t| t.breaks as f32),
                avg(&|t| t.bursts as f32),
                avg(&|t| t.awakens as f32),
                avg(&|t| t.held),
                pct(&|t| t.tags == 0 && t.threats == 0),
                avg(&|t| t.strikes as f32),
            );
            if args().nth(2).is_some() {
                for (k, name) in TackleKind::NAMES.iter().enumerate() {
                    let c = |e: usize| avg(&|t| t.ends[k][e] as f32);
                    println!(
                        "      {name:<7} struck {:.2} feint {:.2} grab {:.2} miss {:.2} countered {:.2}",
                        c(0),
                        c(1),
                        c(2),
                        c(3),
                        c(4)
                    );
                }
            }
        }
    }
}
