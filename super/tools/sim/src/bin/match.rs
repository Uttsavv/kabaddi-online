//! match [raids] [matches] [level]: how each kind of person defends against each robot raider, and how whole matches come out.
use super_sim::kinds::*;
use super_sim::world::Sim;
use super_sim_tools::human::Style as Raids;
use super_sim_tools::keeper::{Fan, Guard};
use super_sim_tools::{defend, full_match, spread};

fn main() {
    let arg = |n: usize| std::env::args().nth(n);
    let number = |n: usize, or: u32| arg(n).and_then(|a| a.parse().ok()).unwrap_or(or);
    let (n, matches) = (number(1, 300), number(2, 60));
    let levels = Difficulty::ALL
        .iter()
        .filter(|l| arg(3).is_none_or(|a| a == l.name()));
    for level in levels.clone() {
        for (guard, name) in Guard::ALL {
            let mut row = format!("{:6} {name:9} |", level.name());
            let mut sum = [0.0f32; 3];
            for style in &Style::ALL[1..] {
                let all = spread(n, |k| defend(k, *level, 7, *style, guard));
                let share = |f: &dyn Fn(&super_sim_tools::Tally) -> bool| {
                    all.iter().filter(|t| f(t)).count() as f32 * 100.0 / n as f32
                };
                let won = [
                    share(&|t| t.lost()),
                    share(&|t| t.scored()),
                    share(&|t| t.outcome == Outcome::Empty),
                ];
                let secs = all.iter().map(|t| t.seconds).sum::<f32>() / n as f32;
                row += &format!(
                    " {} {:3.0}/{:3.0}/{:3.0} {secs:4.1}s |",
                    &style.name()[..5],
                    won[0],
                    won[1],
                    won[2],
                );
                (0..3).for_each(|i| sum[i] += won[i] / 4.0);
            }
            println!(
                "{row} all: stops {:3.0} loses {:3.0} empty {:3.0}",
                sum[0], sum[1], sum[2]
            );
        }
    }
    for level in levels {
        for (raids, guard, name) in [
            (Raids::Newcomer, Guard::Newcomer, "newcomer"),
            (Raids::Decent, Guard::Decent, "decent"),
            (Raids::Expert, Guard::Expert, "expert"),
            (Raids::Masher, Guard::Masher, "masher"),
        ] {
            let all = spread(matches, |k| {
                let mut fan = Fan::new(0, raids, guard, k);
                full_match(k, *level, 180, &mut |s: &Sim, i| fan.play(s, i))
            });
            let sum = |f: &dyn Fn(&super_sim_tools::Record) -> u32| {
                all.iter().map(f).sum::<u32>() as f32 / matches.max(1) as f32
            };
            let (mine, theirs, played) = (
                sum(&|m| m.score[0] as u32),
                sum(&|m| m.score[1] as u32),
                sum(&|m| m.raids as u32),
            );
            println!(
                "{:6} {name:9} 2x3 min: {mine:4.1} - {theirs:4.1} in {played:4.1} raids, {:.1} real min, all outs {:.1}, wins {:3.0}% level {:2.0}% | per 80 raids {:3.0} - {:3.0}",
                level.name(),
                sum(&|m| m.ticks) / 3600.0,
                sum(&|m| m.all_outs),
                sum(&|m| (m.score[0] > m.score[1]) as u32) * 100.0,
                sum(&|m| (m.score[0] == m.score[1]) as u32) * 100.0,
                mine * 80.0 / played,
                theirs * 80.0 / played
            );
        }
    }
}
