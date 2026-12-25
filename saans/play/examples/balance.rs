use saans_play::{Bout, Event, Input, Level, Options, Phase, Signal};
use saans_rules::{Ending, Format};
use std::collections::BTreeMap;

fn main() {
    let mut tally: BTreeMap<String, u32> = BTreeMap::new();
    let mut add = |key: String| *tally.entry(key).or_default() += 1;
    for seed in 1..=60 {
        let mut bout = Bout::new(Options {
            level: Level::Pro,
            format: Format {
                raids_per_half: 10,
                tie_break_raids: 5,
            },
            player: None,
            seed,
        });
        while !matches!(bout.phase, Phase::Finished { .. }) {
            for signal in bout.step(Input::default()) {
                match (signal, bout.phase) {
                    (Signal::Scored, Phase::Aftermath { verdict, .. }) => {
                        add(format!("verdict {:?}", verdict.headline));
                        add(format!("bonus {}", verdict.bonus));
                        add("raids".into());
                    }
                    (Signal::Raid(Event::Dodged { kind, .. }), _) => {
                        add(format!("dodged {kind:?}"))
                    }
                    (Signal::Raid(Event::Caught { tackle, .. }), _) => {
                        add(format!("caught {tackle:?}"))
                    }
                    (Signal::Raid(Event::Touched { .. }), _) => add("touched".into()),
                    (Signal::Raid(Event::Windup { .. }), _) => add("windup".into()),
                    (Signal::Raid(Event::Reached { .. }), _) => add("reach".into()),
                    (Signal::Raid(Event::Ended(ending)), _) => {
                        let held = bout.raid.grips() > 0;
                        add(format!("end {ending:?} held={held}"));
                        if held && ending == Ending::ReachedHome {
                            add(format!("escaped with {}", bout.raid.grips()));
                        }
                    }
                    (_, _) => {}
                }
            }
        }
    }
    for (key, count) in tally {
        println!("{count:6} {key}");
    }
}
