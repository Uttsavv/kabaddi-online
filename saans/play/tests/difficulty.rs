//! Plays full matches with a scripted person: a reaction time and a chance of reading right.

use glam::{Vec2, vec2};
use saans_play::{
    Act, Bout, Dodge, Input, Level, Options, Phase, RaiderState, Rng, Seat, TICK, Tackle,
};
use saans_rules::{Format, Side};

struct Person {
    delay: f32,
    skill: f32,
    rng: Rng,
    seen: f32,
    answered: bool,
    tapped: f32,
    wait: f32,
}

impl Person {
    fn play(&mut self, bout: &Bout) -> Input {
        let raid = &bout.raid;
        let r = &raid.raider;
        self.tapped -= TICK;
        self.wait -= TICK;
        if let RaiderState::Held { .. } = r.state {
            let act =
                (raid.beat_error() < 0.1 && self.tapped <= 0.0 && self.rng.chance(self.skill))
                    .then_some(Act::Touch);
            if act.is_some() || raid.beat_error() < 0.1 {
                self.tapped = 0.2;
            }
            return Input {
                steer: vec2(0.0, -1.0),
                act,
            };
        }
        if raid.setup.seat == Seat::Raider {
            let Some((_, tackle)) = raid.threat() else {
                self.seen = 0.0;
                self.answered = false;
                let target = raid
                    .defenders
                    .iter()
                    .filter(|d| !d.touched && !d.stepped_out)
                    .min_by(|a, b| a.pos.distance(r.pos).total_cmp(&b.pos.distance(r.pos)));
                let home = raid.touches() > 0 || raid.clock < 5.0;
                return match target {
                    Some(d) if !home => Input {
                        steer: (d.pos - r.pos).normalize_or_zero(),
                        act: (d.pos.distance(r.pos) < 1.35).then_some(Act::Touch),
                    },
                    Some(_) | None => Input {
                        steer: vec2(0.0, -1.0),
                        act: None,
                    },
                };
            };
            self.seen += TICK;
            let act = (self.seen > self.delay && !self.answered).then(|| {
                self.answered = true;
                let kind = if self.rng.chance(self.skill) {
                    tackle.beaten_by()
                } else {
                    self.rng.pick(&Dodge::ALL)
                };
                Act::Dodge(kind)
            });
            return Input {
                steer: vec2(0.0, -0.4),
                act,
            };
        }
        let Some(lead) = raid.defenders.get(raid.lead) else {
            return Input::default();
        };
        let gap = r.pos - lead.pos;
        let strike = gap.length() < 1.9 && self.wait <= 0.0 && raid.entered;
        if strike {
            self.wait = 1.2;
        }
        let pick = Tackle::ALL
            .into_iter()
            .find(|t| t.beaten_by() != r.lean)
            .unwrap_or(Tackle::Waist);
        Input {
            steer: if raid.entered && gap.length() > 1.6 {
                gap.normalize_or_zero()
            } else {
                Vec2::ZERO
            },
            act: strike.then_some(Act::Tackle(pick)),
        }
    }
}

#[test]
fn harder_levels_beat_a_new_player_more_often() {
    let mut new_player = vec![];
    for level in [Level::Rookie, Level::Pro, Level::Legend] {
        for (name, delay, skill) in [
            ("new", 0.55, 0.45),
            ("good", 0.38, 0.75),
            ("sharp", 0.28, 0.93),
        ] {
            let (mut wins, mut mine, mut theirs, mut secs) = (0, 0, 0, 0.0);
            for seed in 1..=60 {
                let mut bout = Bout::new(Options {
                    level,
                    format: Format {
                        raids_per_half: 4,
                        tie_break_raids: 5,
                    },
                    player: Some(Side::Home),
                    seed,
                });
                let mut person = Person {
                    delay,
                    skill,
                    rng: Rng::new(seed + 99),
                    seen: 0.0,
                    answered: false,
                    tapped: 0.0,
                    wait: 0.0,
                };
                while !matches!(bout.phase, Phase::Finished { .. }) {
                    let input = person.play(&bout);
                    bout.step(input);
                    secs += TICK;
                }
                mine += bout.game.team(Side::Home).score;
                theirs += bout.game.team(Side::Away).score;
                wins += u32::from(matches!(
                    bout.phase,
                    Phase::Finished {
                        winner: Some(Side::Home)
                    }
                ));
            }
            println!(
                "{level:?} {name}: wins {}%, {:.1} to {:.1}, {:.0}s a match",
                wins * 100 / 60,
                mine as f32 / 60.0,
                theirs as f32 / 60.0,
                secs / 60.0
            );
            if name == "new" {
                new_player.push(wins * 100 / 60);
            }
        }
    }
    assert!(
        new_player[0] >= 70,
        "Rookie should welcome a new player: {new_player:?}"
    );
    assert!(
        new_player[2] <= 60,
        "Legend should not be a walkover: {new_player:?}"
    );
    assert!(new_player[0] > new_player[1] && new_player[1] > new_player[2]);
}
