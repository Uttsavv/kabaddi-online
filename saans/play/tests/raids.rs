use glam::{Vec2, vec2};
use saans_play::{
    Act, Bout, DefenderState, Dodge, Event, Input, Level, Options, Phase, Raid, RaiderState, Seat,
    Setup, Signal, Tackle,
};
use saans_rules::{Ending, Format, Headline, Players, Side, Stage, mat};

fn setup(seat: Seat) -> Setup {
    Setup {
        raiders: Side::Home,
        raider: 2,
        defenders: Players::ALL,
        bonus_line: Some(mat::BONUS),
        do_or_die: false,
        level: Level::Pro,
        seat,
        focus: [0.0; 2],
        seed: 5,
    }
}

fn duel(tackle: Tackle, gap: f32) -> Raid {
    let mut raid = Raid::new(Setup {
        defenders: [3].into_iter().collect(),
        ..setup(Seat::Raider)
    });
    raid.raider.pos = vec2(0.0, 4.0);
    raid.entered = true;
    raid.defenders[0].pos = vec2(0.0, 4.0 + gap);
    raid.defenders[0].state = DefenderState::Windup {
        tackle,
        t: 0.0,
        seconds: 0.2,
        feint: None,
    };
    raid
}

fn answer(mut raid: Raid, dodge: Option<Dodge>) -> Vec<Event> {
    let mut seen = vec![];
    let mut sent = false;
    for _ in 0..240 {
        let lunging = matches!(raid.defenders[0].state, DefenderState::Lunge { .. });
        let act = dodge.filter(|_| lunging && !sent).map(Act::Dodge);
        sent |= act.is_some();
        seen.extend(raid.step(Input {
            steer: Vec2::ZERO,
            act,
        }));
        if seen
            .iter()
            .any(|e| matches!(e, Event::Dodged { .. } | Event::Caught { .. }))
        {
            break;
        }
    }
    seen
}

#[test]
fn each_tackle_is_beaten_by_exactly_one_dodge() {
    for tackle in Tackle::ALL {
        assert!(
            answer(duel(tackle, 1.6), None)
                .iter()
                .any(|e| matches!(e, Event::Caught { .. })),
            "{tackle:?} must catch a raider who does nothing"
        );
        let right = answer(duel(tackle, 1.6), Some(tackle.beaten_by()));
        assert!(
            right.iter().any(|e| matches!(e, Event::Dodged { .. })),
            "{tackle:?} {right:?}"
        );
        for wrong in Dodge::ALL.into_iter().filter(|&d| d != tackle.beaten_by()) {
            assert!(
                !answer(duel(tackle, 1.6), Some(wrong))
                    .iter()
                    .any(|e| matches!(e, Event::Dodged { .. })),
                "{wrong:?} must not beat {tackle:?}"
            );
        }
    }
}

#[test]
fn a_touch_opens_the_lobby_and_counts_at_home() {
    let mut raid = Raid::new(setup(Seat::Raider));
    raid.entered = true;
    raid.raider.pos = raid.defenders[3].pos - vec2(0.0, 1.0);
    let mut events = raid.step(Input {
        steer: Vec2::Y,
        act: Some(Act::Touch),
    });
    for _ in 0..30 {
        events.extend(raid.step(Input::default()));
    }
    assert!(events.iter().any(|e| matches!(e, Event::Touched { .. })));
    assert!(raid.contact);
    raid.raider.state = RaiderState::Free;
    raid.raider.pos = vec2(mat::PLAY_HALF_WIDTH + 0.4, 0.05);
    let events = raid.step(Input {
        steer: vec2(0.0, -1.0),
        act: None,
    });
    let _ = raid.step(Input {
        steer: vec2(0.0, -1.0),
        act: None,
    });
    assert!(!events.contains(&Event::Ended(Ending::SteppedOut)));
    assert!(raid.facts(Ending::ReachedHome).touched.count() >= 1);
}

#[test]
fn the_lobby_is_out_before_any_contact() {
    let mut raid = Raid::new(setup(Seat::Raider));
    raid.raider.pos = vec2(mat::PLAY_HALF_WIDTH + 0.05, 2.0);
    assert!(
        raid.step(Input::default())
            .contains(&Event::Ended(Ending::SteppedOut))
    );
}

#[test]
fn breath_runs_out_at_thirty_seconds() {
    let mut raid = Raid::new(setup(Seat::Raider));
    let mut ticks = 0;
    while raid.ending.is_none() {
        raid.step(Input::default());
        ticks += 1;
        assert!(ticks < 2000);
    }
    assert_eq!(raid.ending, Some(Ending::LostBreath));
    assert!((1795..=1805).contains(&ticks), "{ticks}");
}

#[test]
fn computer_matches_finish_and_look_like_kabaddi() {
    let mut points = [0_u32; 2];
    let mut raids = 0;
    let (mut empty, mut won, mut tackled, mut super_raids, mut all_outs) = (0, 0, 0, 0, 0);
    let mut seconds = 0.0;
    for seed in 0..60 {
        let mut bout = Bout::new(Options {
            level: Level::Pro,
            format: Format {
                raids_per_half: 10,
                tie_break_raids: 5,
            },
            player: None,
            seed: seed + 1,
        });
        for _ in 0..400_000 {
            if matches!(bout.phase, Phase::Finished { .. }) {
                break;
            }
            for signal in bout.step(Input::default()) {
                let Phase::Aftermath { verdict, .. } = bout.phase else {
                    continue;
                };
                if signal != Signal::Scored {
                    continue;
                }
                raids += 1;
                seconds += 30.0 - bout.raid.clock;
                points[0] += verdict.raid_points;
                points[1] += verdict.defence_points;
                all_outs += u32::from(verdict.all_out.is_some());
                match verdict.headline {
                    Headline::Empty => empty += 1,
                    Headline::Touch | Headline::BonusOnly => won += 1,
                    Headline::SuperRaid => {
                        won += 1;
                        super_raids += 1;
                    }
                    Headline::Tackle
                    | Headline::SuperTackle
                    | Headline::RaiderOut
                    | Headline::DoOrDieFailed
                    | Headline::NoBaulk => tackled += 1,
                }
            }
        }
        assert!(matches!(bout.game.stage(), Stage::Finished { .. }));
    }
    let share = |n: u32| n as f32 / raids as f32;
    println!(
        "raids {raids} won {:.2} lost {:.2} empty {:.2} super {super_raids} all-outs {all_outs} points {points:?} avg {:.1}s",
        share(won),
        share(tackled),
        share(empty),
        seconds / raids as f32
    );
    assert!((0.3..0.7).contains(&share(won)), "raid success");
    assert!((0.2..0.6).contains(&share(tackled)), "raid failure");
    assert!(all_outs > 0);
}
