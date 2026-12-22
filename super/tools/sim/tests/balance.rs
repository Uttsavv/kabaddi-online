use super_sim::kinds::*;
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{Tally, play_with, raid};

const RAIDS: u32 = 400;

fn careful(level: Difficulty) -> Vec<Tally> {
    (0..RAIDS)
        .map(|i| {
            play_with(
                raid(i * 7 + 1, level, Skill::Expert, 7),
                Some((Human::new(Style::Careful, i), 0)),
            )
        })
        .collect()
}

fn percent(raids: &[Tally], f: impl Fn(&Tally) -> bool) -> f32 {
    100.0 * raids.iter().filter(|t| f(t)).count() as f32 / raids.len() as f32
}

#[test]
fn a_careful_raider_fares_as_intended_at_every_level() {
    for (level, home) in Difficulty::ALL
        .iter()
        .zip([57.0..=73.0, 42.0..=57.0, 29.0..=44.0])
    {
        let raids = careful(*level);
        let won = percent(&raids, |t| t.success);
        assert!(home.contains(&won), "{level:?} home {won}, not {home:?}");

        let rout = percent(&raids, |t| t.success && t.tags >= 3);
        assert!(rout < 16.0, "{level:?} home with three or more {rout}");

        let mut seconds: Vec<f32> = raids.iter().map(|t| t.seconds).collect();
        seconds.sort_by(f32::total_cmp);
        let half = seconds[seconds.len() / 2];
        assert!((7.5..14.0).contains(&half), "{level:?} median {half} s");

        let phantoms = raids.iter().map(|t| t.phantoms).sum::<u32>() as f32 / RAIDS as f32;
        assert!(
            (0.08..0.4).contains(&phantoms),
            "{level:?} phantoms a raid {phantoms}"
        );
        assert!(
            percent(&raids, |t| t.phantoms > 1) < 3.0,
            "{level:?} phantoms chain"
        );
    }
}
