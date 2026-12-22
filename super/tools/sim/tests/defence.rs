//! What each kind of defender gets out of a raid, and what a whole match comes to.
use super_sim::Input;
use super_sim::kinds::*;
use super_sim::world::{PLAYERS, Sim};
use super_sim_tools::human::Style as Raids;
use super_sim_tools::keeper::{Fan, Guard};
use super_sim_tools::{defend, full_match, scripted};

const RAIDS: u32 = 220;

/// Stopped, lost and empty raids in a hundred against one style of raider.
fn against(style: Style, level: Difficulty, guard: Guard) -> [f32; 3] {
    let mut n = [0.0; 3];
    for k in 1..=RAIDS {
        let t = defend(k + 9000, level, 7, style, guard);
        n[if t.lost() {
            0
        } else if t.scored() {
            1
        } else {
            2
        }] += 100.0 / RAIDS as f32;
    }
    n
}

fn record(level: Difficulty, guard: Guard) -> [f32; 3] {
    let all: Vec<_> = Style::ALL[1..]
        .iter()
        .map(|s| against(*s, level, guard))
        .collect();
    let n = std::array::from_fn(|i| all.iter().map(|a| a[i]).sum::<f32>() / all.len() as f32);
    println!("{} {guard:?} {n:.0?}", level.name());
    n
}

#[test]
fn a_decent_defender_stops_what_the_design_says() {
    for (level, want) in [
        (Difficulty::Easy, 47.0),
        (Difficulty::Normal, 42.0),
        (Difficulty::Hard, 32.0),
    ] {
        let [stops, loses, _] = record(level, Guard::Decent);
        assert!(
            (stops - want).abs() < 7.0 && loses < 62.0,
            "{}: {stops} and {loses}, wanted {want}",
            level.name()
        );
    }
}

#[test]
fn patience_beats_a_quick_thumb() {
    for level in Difficulty::ALL {
        let [new, decent, expert, masher, rash, statue] = [
            Guard::Newcomer,
            Guard::Decent,
            Guard::Expert,
            Guard::Masher,
            Guard::Rash,
            Guard::Statue,
        ]
        .map(|g| record(*level, g));
        // Raids won less raids lost: a beginner may stop as many, but gives more away.
        let net = |r: [f32; 3]| r[0] - r[1];
        assert!(
            net(new) < net(decent) && net(decent) < net(expert) && net(new) + 4.0 < net(expert),
            "{}",
            level.name()
        );
        for fool in [masher, statue] {
            assert!(
                fool[0] < decent[0] - 14.0,
                "{}: {fool:?} against {decent:?}",
                level.name()
            );
        }
        // On easy a rushed tackle may hold, but it costs him far more than it wins.
        assert!(
            rash[1] > decent[1] + 12.0
                && (*level == Difficulty::Easy || rash[0] < decent[0] - 14.0),
            "{}: {rash:?} against {decent:?}",
            level.name()
        );
    }
}

#[test]
fn every_style_of_raider_can_be_stopped_and_can_score() {
    for style in &Style::ALL[1..] {
        let [stops, loses, _] = against(*style, Difficulty::Normal, Guard::Decent);
        println!("{} {stops:.0} {loses:.0}", style.name());
        assert!(
            (22.0..62.0).contains(&stops) && (25.0..68.0).contains(&loses),
            "{}",
            style.name()
        );
    }
}

#[test]
fn a_whole_match_comes_to_a_real_score() {
    const MATCHES: u32 = 40;
    for (level, wins) in [
        (Difficulty::Normal, 0.55..0.95),
        (Difficulty::Hard, 0.25..0.65),
    ] {
        let (mut score, mut raids, mut won, mut ticks) = ([0.0f32; 2], 0.0, 0.0, 0.0);
        for k in 1..=MATCHES {
            let mut fan = Fan::new(0, Raids::Decent, Guard::Decent, k);
            let m = full_match(k, level, 180, &mut |s: &Sim, i| fan.play(s, i));
            (0..2).for_each(|i| score[i] += m.score[i] as f32);
            raids += m.raids as f32;
            won += (m.score[0] > m.score[1]) as u32 as f32 / MATCHES as f32;
            ticks += m.ticks as f32 / MATCHES as f32;
        }
        // A forty-minute match has about eighty raids.
        let [mine, theirs] = score.map(|s| s * 80.0 / raids);
        println!(
            "{} {mine:.0} {theirs:.0} won {won:.2} minutes {:.1}",
            level.name(),
            ticks / 3600.0
        );
        assert!(
            (28.0..48.0).contains(&mine) && (27.0..42.0).contains(&theirs) && wins.contains(&won)
        );
        assert!(ticks < 10.5 * 3600.0);
    }
}

/// Any hands at all, on one side or both, always reach full time.
#[test]
fn no_match_ever_gets_stuck() {
    for seed in 0..300u32 {
        let both = seed.is_multiple_of(3);
        let mut seat = [3i8, 10];
        let m = full_match(
            seed,
            Difficulty::ALL[seed as usize % 3],
            60,
            &mut |s: &Sim, inputs: &mut [Option<Input>; PLAYERS]| {
                for side in 0..if both { 2 } else { 1 } {
                    seat[side] = s.best_placed(side as u8, seat[side]);
                    if (s.tick + seed).is_multiple_of(71) {
                        seat[side] = s.relief(side as u8, seat[side]).unwrap_or(seat[side]);
                    }
                    // A third of them leave the controls alone for long stretches.
                    let away = seed % 3 == 1 && (s.tick / 600).is_multiple_of(2);
                    inputs[seat[side] as usize] = Some(if away {
                        Input::default()
                    } else {
                        scripted(s.tick, seed * 17 + side as u32)
                    });
                }
            },
        );
        assert!(m.raids >= 4, "seed {seed}: {} raids", m.raids);
    }
}
