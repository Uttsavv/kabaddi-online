//! What each kind of player gets out of a raid. The numbers are the design; the tolerance is the sampling.
use super_sim::kinds::*;
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{Tally, play, raid};

const RAIDS: u32 = 700;

struct Record {
    scored: f32,
    empty: f32,
    lost: f32,
    hands: f32,
    super_raids: f32,
    median: f32,
}

fn record(style: Style, level: Difficulty) -> Record {
    let all: Vec<Tally> = (1..=RAIDS)
        .map(|k| play(raid(k + 5000, level, 7), Some(&mut Human::new(style, k))))
        .collect();
    let share = |f: &dyn Fn(&Tally) -> bool| {
        all.iter().filter(|t| f(t)).count() as f32 * 100.0 / RAIDS as f32
    };
    let mut seconds: Vec<f32> = all.iter().map(|t| t.seconds).collect();
    seconds.sort_by(f32::total_cmp);
    Record {
        scored: share(&Tally::scored),
        empty: share(&|t| t.outcome == Outcome::Empty),
        lost: share(&Tally::lost),
        hands: all.iter().map(|t| t.hands as f32).sum::<f32>() / RAIDS as f32,
        super_raids: share(&|t| t.super_raid),
        median: seconds[seconds.len() / 2],
    }
}

#[test]
fn a_decent_player_gets_what_the_design_says() {
    for (level, want) in [
        (Difficulty::Easy, [55.0, 25.0, 20.0]),
        (Difficulty::Normal, [42.0, 30.0, 28.0]),
        (Difficulty::Hard, [34.0, 33.0, 33.0]),
    ] {
        let r = record(Style::Decent, level);
        let got = [r.scored, r.empty, r.lost];
        println!(
            "{} {got:?} hands {:.2} super {:.1} median {:.1}",
            level.name(),
            r.hands,
            r.super_raids,
            r.median
        );
        assert!(
            got.iter().zip(want).all(|(g, w)| (g - w).abs() < 7.0),
            "{}: {got:?}, wanted {want:?}",
            level.name()
        );
        assert!(r.hands < 1.1 && r.super_raids < 5.0);
        assert!((11.0..20.0).contains(&r.median), "median {}", r.median);
    }
}

#[test]
fn brains_beat_thumbs() {
    for level in Difficulty::ALL {
        let [new, decent, expert, masher, straight] = [
            Style::Newcomer,
            Style::Decent,
            Style::Expert,
            Style::Masher,
            Style::Straight,
        ]
        .map(|s| record(s, *level));
        assert!(
            new.scored + 6.0 < decent.scored && decent.scored + 6.0 < expert.scored,
            "{}",
            level.name()
        );
        for fool in [&masher, &straight] {
            assert!(
                fool.scored < decent.scored - 9.0 && fool.lost > decent.lost + 25.0,
                "{}: {} and {}",
                level.name(),
                fool.scored,
                fool.lost
            );
        }
    }
}

#[test]
fn a_dash_is_a_dare() {
    for level in Difficulty::ALL {
        let [expert, dasher, rusher] =
            [Style::Expert, Style::Dasher, Style::Rusher].map(|s| record(s, *level));
        let name = level.name();
        println!(
            "{name}: expert {:.0}/{:.0} hands {:.2}, dasher {:.0}/{:.0} hands {:.2}, rusher lost {:.0}",
            expert.scored,
            expert.lost,
            expert.hands,
            dasher.scored,
            dasher.lost,
            dasher.hands,
            rusher.lost
        );
        assert!(
            rusher.lost > 70.0,
            "{name}: a dash at whoever is nearest is punished, {}",
            rusher.lost
        );
        assert!(
            dasher.hands > expert.hands + 0.02,
            "{name}: a dash well used takes more hands, {} against {}",
            dasher.hands,
            expert.hands
        );
        assert!(
            dasher.lost > expert.lost + 4.0,
            "{name}: and costs more raids, {} against {}",
            dasher.lost,
            expert.lost
        );
    }
}
