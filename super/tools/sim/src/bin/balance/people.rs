use super_sim::kinds::*;
use super_sim::tune::TICK;
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{Tally, play_with, raid};

struct Pool(Vec<Tally>);

impl Pool {
    fn pct(&self, f: impl Fn(&Tally) -> bool) -> f32 {
        100.0 * self.0.iter().filter(|t| f(t)).count() as f32 / self.0.len() as f32
    }
    fn avg(&self, f: impl Fn(&Tally) -> f32) -> f32 {
        self.0.iter().map(f).sum::<f32>() / self.0.len() as f32
    }
    fn at(&self, f: impl Fn(&Tally) -> f32, q: f32) -> f32 {
        let mut v: Vec<f32> = self.0.iter().map(f).collect();
        v.sort_by(f32::total_cmp);
        v[((v.len() - 1) as f32 * q) as usize]
    }
    fn share(&self, k: usize) -> f32 {
        let total: f32 = self.0.iter().flat_map(|t| t.calm).sum();
        100.0 * self.0.iter().map(|t| t.calm[k]).sum::<f32>() / total
    }
}

fn mean(v: &[f32]) -> f32 {
    v.iter().sum::<f32>() / v.len().max(1) as f32
}

/// How people of each kind fare, raiding and then defending.
pub fn table(n: u32) {
    println!(
        "{:<8}{:<14}{:>6}{:>6}{:>6}{:>6}{:>6}{:>7}{:>6}{:>6} |{:>6}{:>6}{:>6} |{:>5}{:>5}{:>5}{:>7}{:>6} |{:>6}{:>7} |{:>6}{:>6}{:>6}{:>6}{:>6} |{:>6}{:>6}{:>6}{:>6}",
        "level",
        "raider",
        "touch",
        "home",
        "tags",
        "3+",
        "4+",
        "caught",
        "out",
        "net",
        "p10 s",
        "med s",
        "p90 s",
        "calm",
        "rise",
        "high",
        "spike",
        "warn",
        "quiet",
        "tell p5",
        "phant",
        "awake",
        "grabs",
        "break",
        "stand",
        "brush",
        "tap",
        "dash",
        "thrown"
    );
    let only = std::env::var("LEVEL").ok();
    for (d, level) in Difficulty::ALL
        .iter()
        .zip(Difficulty::NAMES)
        .filter(|l| only.as_deref().is_none_or(|o| o == *l.1))
    {
        for (k, name) in Style::ALL
            .iter()
            .zip(Style::NAMES)
            .filter(|s| std::env::var("STYLE").map_or(true, |o| o.contains(*s.1)))
        {
            let pool = Pool(
                (0..n)
                    .map(|i| {
                        play_with(
                            raid(i * 7 + 1, *d, Skill::Expert, 7),
                            Some((Human::new(*k, i), 0)),
                        )
                    })
                    .collect(),
            );
            let spikes: Vec<f32> = pool
                .0
                .iter()
                .flat_map(|t| t.spike.iter().copied())
                .collect();
            let mut tells: Vec<u32> = pool
                .0
                .iter()
                .flat_map(|t| t.tells.iter().copied())
                .collect();
            tells.sort_unstable();
            let warn = pool.avg(|t| t.warned) / pool.avg(|t| t.seconds) * 100.0;
            // What the raid is worth: a caught raider costs a point and his own place on the mat.
            let net = pool.avg(|t| {
                if t.success {
                    t.points as f32
                } else if t.empty {
                    0.0
                } else {
                    -(t.points as f32) - 1.0
                }
            });
            println!(
                "{level:<8}{name:<14}{:>6.0}{:>6.0}{:>6.2}{:>6.1}{:>6.1}{:>7.0}{:>6.1}{:>6.2} |{:>6.1}{:>6.1}{:>6.1} |{:>5.0}{:>5.0}{:>5.0}{:>7.2}{:>6.0} |{:>6.2}{:>7} |{:>6.2}{:>6.2}{:>6.2}{:>6.2}{:>6.0} |{:>6.2}{:>6.2}{:>6.2}{:>6.2}",
                pool.pct(|t| t.tags > 0),
                pool.pct(|t| t.success),
                pool.avg(|t| t.tags as f32),
                pool.pct(|t| t.success && t.tags >= 3),
                pool.pct(|t| t.success && t.tags >= 4),
                pool.pct(|t| t.outcome == Outcome::Caught),
                pool.pct(|t| t.outcome == Outcome::Out),
                net,
                pool.at(|t| t.seconds, 0.1),
                pool.at(|t| t.seconds, 0.5),
                pool.at(|t| t.seconds, 0.9),
                pool.share(0),
                pool.share(1),
                pool.share(2),
                mean(&spikes),
                warn,
                pool.at(|t| t.quiet, 0.9),
                tells
                    .get(tells.len() / 20)
                    .map_or(0.0, |&t| t as f32 * TICK)
                    .to_string()
                    .chars()
                    .take(5)
                    .collect::<String>(),
                pool.avg(|t| t.phantoms as f32),
                pool.avg(|t| t.awakens as f32),
                pool.avg(|t| t.grabs as f32),
                pool.avg(|t| t.breaks as f32),
                pool.pct(|t| t.last_stand),
                pool.avg(|t| t.by[0] as f32),
                pool.avg(|t| t.by[1] as f32),
                pool.avg(|t| t.by[2] as f32),
                pool.avg(|t| t.taps as f32),
            );
        }
    }
    println!(
        "\n{:<8}{:<14}{:<11}{:>7}{:>8}{:>6}{:>9}{:>7}{:>7}",
        "level", "defender", "raider", "stop", "caught", "tags", "grabs", "s", "awake"
    );
    for (d, skill) in [
        (Difficulty::Easy, Skill::Basher),
        (Difficulty::Normal, Skill::Competent),
        (Difficulty::Hard, Skill::Expert),
    ] {
        for k in [Style::First, Style::Casual, Style::Good] {
            let pool = Pool(
                (0..n)
                    .map(|i| play_with(raid(i * 7 + 1, d, skill, 7), Some((Human::new(k, i), 1))))
                    .collect(),
            );
            println!(
                "{:<8}{:<14}{:<11}{:>7.0}{:>8.0}{:>6.2}{:>9.2}{:>7.1}{:>7.2}",
                d.name(),
                Style::NAMES[k as usize],
                skill.name(),
                pool.pct(|t| !t.success),
                pool.pct(|t| t.outcome == Outcome::Caught),
                pool.avg(|t| t.tags as f32),
                pool.avg(|t| t.grabs as f32),
                pool.avg(|t| t.seconds),
                pool.avg(|t| t.awakens as f32),
            );
        }
    }
}
