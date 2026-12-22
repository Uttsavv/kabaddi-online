//! balance [raids] — how each kind of player fares at each difficulty.
use super_sim::kinds::*;
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{Tally, play, raid};

fn row(name: &str, level: Difficulty, men: usize, n: u32, style: Option<Style>) {
    let all: Vec<Tally> = (0..n)
        .map(|k| {
            play(
                raid(k + 1, level, men),
                style.map(|s| Human::new(s, k + 1)).as_mut(),
            )
        })
        .collect();
    let share =
        |f: &dyn Fn(&Tally) -> bool| all.iter().filter(|t| f(t)).count() as f32 * 100.0 / n as f32;
    let mean = |f: &dyn Fn(&Tally) -> f32| all.iter().map(f).sum::<f32>() / n as f32;
    let mut secs: Vec<f32> = all.iter().map(|t| t.seconds).collect();
    secs.sort_by(f32::total_cmp);
    let plays: String = Play::ALL[1..]
        .iter()
        .map(|p| {
            format!(
                " {}{:.0}/{:.0}",
                &p.name()[..2],
                share(&|t| t.plays.contains(p)),
                share(&|t| t.fell_to == Some(*p))
            )
        })
        .collect();
    let mut tells: Vec<u32> = all.iter().flat_map(|t| t.tells.clone()).collect();
    tells.sort_unstable();
    println!(
        "{:6} {name:9} {men} | score {:3.0} empty {:3.0} lost {:3.0} (out {:2.0}) | hands {:.2} super {:4.1} bonus {:2.0} | {:4.1}s | feint {:.1} lure {:.2} tackle {:.1} miss {:.1} grab {:.2} break {:.2} perfect {:.2} | tell {:.2}s |{plays}",
        level.name(),
        share(&|t| t.scored()),
        share(&|t| t.outcome == Outcome::Empty),
        share(&|t| t.lost()),
        share(&|t| matches!(t.outcome, Outcome::Out | Outcome::Breathless)),
        mean(&|t| t.hands as f32),
        share(&|t| t.super_raid),
        share(&|t| t.bonus),
        secs[secs.len() / 2],
        mean(&|t| t.feints as f32),
        mean(&|t| t.lured as f32),
        mean(&|t| t.tackles as f32),
        mean(&|t| t.misses as f32),
        mean(&|t| t.grabs as f32),
        mean(&|t| t.breaks as f32),
        mean(&|t| t.perfects as f32),
        tells.get(tells.len() / 10).copied().unwrap_or(0) as f32 / 60.0,
    );
}

fn main() {
    let n = std::env::args()
        .nth(1)
        .and_then(|a| a.parse().ok())
        .unwrap_or(400);
    for level in Difficulty::ALL {
        for (style, name) in Style::ALL.iter().zip(Style::NAMES) {
            row(name, *level, 7, n, Some(*style));
        }
        row("robot", *level, 7, n, None);
        for men in [5, 3] {
            row("decent", *level, men, n, Some(Style::Decent));
        }
        println!();
    }
}
