//! What each kind of defender gets out of a raid, and what a whole match comes to. The numbers are the design; the tolerance is the sampling.
use super_sim::Input;
use super_sim::kinds::*;
use super_sim::world::{PLAYERS, Sim};
use super_sim_tools::human::Style as Raids;
use super_sim_tools::keeper::{Fan, Guard};
use super_sim_tools::{defend, full_match, scripted, spread};

/// Against each style of raider, so a record is 2000 raids.
const RAIDS: u32 = 500;
const MATCHES: u32 = 300;

/// Stopped, lost and empty raids in a hundred against one style of raider.
fn against(style: Style, level: Difficulty, guard: Guard) -> [f32; 3] {
    let all = spread(RAIDS, |k| defend(k + 9000, level, 7, style, guard));
    let share = |f: &dyn Fn(&super_sim_tools::Tally) -> bool| {
        all.iter().filter(|t| f(t)).count() as f32 * 100.0 / RAIDS as f32
    };
    let (stops, loses) = (share(&|t| t.lost()), share(&|t| t.scored()));
    [stops, loses, 100.0 - stops - loses]
}

/// The same against all of them, and the least and most stops any one style allowed.
struct Record {
    stops: f32,
    loses: f32,
    range: [f32; 2],
}

fn record(level: Difficulty, guard: Guard) -> Record {
    let all: Vec<_> = Style::ALL[1..]
        .iter()
        .map(|s| against(*s, level, guard))
        .collect();
    let mean = |i: usize| all.iter().map(|a| a[i]).sum::<f32>() / all.len() as f32;
    let r = Record {
        stops: mean(0),
        loses: mean(1),
        range: [
            all.iter().map(|a| a[0]).fold(100.0, f32::min),
            all.iter().map(|a| a[0]).fold(0.0, f32::max),
        ],
    };
    println!(
        "{} {guard:?} stops {:.1} ({:.0} to {:.0}) loses {:.1}",
        level.name(),
        r.stops,
        r.range[0],
        r.range[1],
        r.loses
    );
    r
}

#[test]
fn stops_grow_with_skill_against_every_style_of_raider() {
    for (guard, want) in [
        (Guard::Statue, 25.0),
        (Guard::Decent, 40.0),
        (Guard::Cutter, 55.0),
    ] {
        let r = record(Difficulty::Normal, guard);
        assert!((r.stops - want).abs() < 5.0, "{guard:?}: {}", r.stops);
        assert!(
            r.range[0] > want - 12.0 && r.range[1] < want + 12.0,
            "{guard:?}: {:?}",
            r.range
        );
    }
}

#[test]
fn hammering_the_button_is_worse_than_leaving_it_alone_but_not_hopeless() {
    for level in Difficulty::ALL {
        let [masher, statue] = [Guard::Masher, Guard::Statue].map(|g| record(*level, g));
        assert!(
            masher.stops + 4.0 < statue.stops && masher.stops > 5.0,
            "{}",
            level.name()
        );
        assert!(masher.loses > statue.loses + 5.0, "{}", level.name());
    }
}

#[test]
fn patience_and_the_way_home_pay_at_every_level() {
    for level in Difficulty::ALL {
        let [new, decent, cutter, expert, rash, statue] = [
            Guard::Newcomer,
            Guard::Decent,
            Guard::Cutter,
            Guard::Expert,
            Guard::Rash,
            Guard::Statue,
        ]
        .map(|g| record(*level, g));
        assert!(
            decent.stops > statue.stops && cutter.stops > statue.stops + 15.0,
            "{}",
            level.name()
        );
        assert!(cutter.stops > decent.stops + 5.0, "{}", level.name());
        assert!(expert.stops > cutter.stops, "{}", level.name());
        // On hard a beginner and a patient man come out alike, because neither is where the raider has to pass.
        let gap = if *level == Difficulty::Hard {
            -3.0
        } else {
            6.0
        };
        assert!(decent.stops > new.stops + gap, "{}", level.name());
        assert!(
            rash.loses > decent.loses + 12.0 && rash.stops < decent.stops - 14.0,
            "{}",
            level.name()
        );
    }
}

/// The ring at his feet is what a person goes by, so it must mean what it shows.
#[test]
fn the_ring_tells_the_truth() {
    let tries: Vec<(f32, bool)> = Style::ALL[1..]
        .iter()
        .flat_map(|s| {
            spread(600, |k| {
                let t = defend(k + 20000, Difficulty::Normal, 7, *s, Guard::Cutter);
                t.tries
            })
        })
        .flatten()
        .collect();
    for (low, high) in [(0.0, 0.3), (0.3, 0.6), (0.6, 0.8), (0.8, 1.0)] {
        let these: Vec<_> = tries
            .iter()
            .filter(|t| (low..high).contains(&t.0))
            .collect();
        let n = these.len() as f32;
        let said = these.iter().map(|t| t.0).sum::<f32>() / n;
        let held = these.iter().filter(|t| t.1).count() as f32 / n;
        println!("ring {said:.2} held {held:.2} of {n}");
        assert!(n > 100.0 && (said - held).abs() < 0.13);
    }
}

#[test]
fn a_whole_match_is_fair_to_the_player_it_is_meant_for() {
    for (level, raids, guard, wins) in [
        (Difficulty::Easy, Raids::Newcomer, Guard::Newcomer, 0.60),
        (Difficulty::Normal, Raids::Decent, Guard::Decent, 0.50),
        (Difficulty::Hard, Raids::Expert, Guard::Expert, 0.50),
    ] {
        let all = spread(MATCHES, |k| {
            let mut fan = Fan::new(0, raids, guard, k + 700);
            full_match(k + 700, level, 180, &mut |s: &Sim, i| fan.play(s, i))
        });
        let mean = |f: &dyn Fn(&super_sim_tools::Record) -> f32| {
            all.iter().map(f).sum::<f32>() / MATCHES as f32
        };
        let won = mean(&|m| (m.score[0] > m.score[1]) as u32 as f32);
        let ticks = mean(&|m| m.ticks as f32);
        // A forty-minute match has about eighty raids.
        let [mine, theirs] =
            [0, 1].map(|i| mean(&|m| m.score[i] as f32) * 80.0 / mean(&|m| m.raids as f32));
        println!(
            "{} {mine:.0} {theirs:.0} won {won:.2} minutes {:.1}",
            level.name(),
            ticks / 3600.0
        );
        assert!((won - wins).abs() < 0.09, "{}: {won}", level.name());
        assert!([mine, theirs].iter().all(|s| (28.0..58.0).contains(s)));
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
