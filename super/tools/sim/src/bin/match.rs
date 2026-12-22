//! match [raids] [matches]: how each kind of person defends against each robot raider, and how whole matches come out.
use super_sim::kinds::*;
use super_sim::world::Sim;
use super_sim_tools::human::Style as Raids;
use super_sim_tools::keeper::{Fan, Guard};
use super_sim_tools::{defend, full_match};

fn main() {
    let arg = |n: usize, or: u32| {
        std::env::args()
            .nth(n)
            .and_then(|a| a.parse().ok())
            .unwrap_or(or)
    };
    let (n, matches) = (arg(1, 300), arg(2, 60));
    for level in Difficulty::ALL {
        for (guard, name) in Guard::ALL {
            let mut row = format!("{:6} {name:9} |", level.name());
            let mut sum = [0u32; 3];
            for style in &Style::ALL[1..] {
                let mut won = [0u32; 3];
                let mut secs = 0.0;
                for k in 1..=n {
                    let t = defend(k, *level, 7, *style, guard);
                    won[if t.lost() {
                        0
                    } else if t.scored() {
                        1
                    } else {
                        2
                    }] += 1;
                    secs += t.seconds;
                }
                row += &format!(
                    " {} {:3.0}/{:3.0}/{:3.0} {:4.1}s |",
                    &style.name()[..5],
                    won[0] as f32 * 100.0 / n as f32,
                    won[1] as f32 * 100.0 / n as f32,
                    won[2] as f32 * 100.0 / n as f32,
                    secs / n as f32
                );
                (0..3).for_each(|i| sum[i] += won[i]);
            }
            let all = (n * 4) as f32 / 100.0;
            println!(
                "{row} all: stops {:3.0} loses {:3.0} empty {:3.0}",
                sum[0] as f32 / all,
                sum[1] as f32 / all,
                sum[2] as f32 / all
            );
        }
    }
    for level in Difficulty::ALL {
        for (raids, guard, name) in [
            (Raids::Newcomer, Guard::Newcomer, "newcomer"),
            (Raids::Decent, Guard::Decent, "decent"),
            (Raids::Expert, Guard::Expert, "expert"),
            (Raids::Masher, Guard::Masher, "masher"),
        ] {
            let (mut mine, mut theirs, mut played, mut won, mut ticks, mut outs) =
                (0u32, 0u32, 0u32, 0u32, 0u32, 0u32);
            for k in 1..=matches {
                let mut fan = Fan::new(0, raids, guard, k);
                let m = full_match(k, *level, 180, &mut |s: &Sim, i| fan.play(s, i));
                mine += m.score[0] as u32;
                theirs += m.score[1] as u32;
                played += m.raids as u32;
                won += (m.score[0] > m.score[1]) as u32;
                ticks += m.ticks;
                outs += m.all_outs;
            }
            let per = |v: u32| v as f32 / matches as f32;
            println!(
                "{:6} {name:9} 2x3 min: {:4.1} - {:4.1} in {:4.1} raids, {:.1} real min, all outs {:.1}, wins {:3.0}% | per 80 raids {:3.0} - {:3.0}",
                level.name(),
                per(mine),
                per(theirs),
                per(played),
                per(ticks) / 3600.0,
                per(outs),
                per(won) * 100.0,
                mine as f32 * 80.0 / played as f32,
                theirs as f32 * 80.0 / played as f32
            );
        }
    }
}
