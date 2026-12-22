//! Every play happens because of what the raider does, and knowing its answer pays.
use std::collections::VecDeque;
use super_sim::kinds::*;
use super_sim::math::{V2, v2};
use super_sim::tune::T;
use super_sim::world::{Sim, World};
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{NOBODY, Tally, play, raid};

const RAIDS: u32 = 400;
const LATE: usize = 18;

fn all(style: Style, level: Difficulty, men: usize) -> Vec<Tally> {
    (1..=RAIDS)
        .map(|k| play(raid(k, level, men), Some(&mut Human::new(style, k))))
        .collect()
}

fn share(of: &[&Tally], f: impl Fn(&Tally) -> bool) -> f32 {
    of.iter().filter(|t| f(t)).count() as f32 / of.len().max(1) as f32
}

struct Drill {
    seen: VecDeque<World>,
    pressed: u32,
    wait: u32,
    side: f32,
    met: bool,
    under: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Plan {
    ReachForCorner,
    FeintFirst,
    HugTheLine,
    CutInside,
    Dubki,
}

impl Drill {
    /// One tick of a raider with a single idea, who sees everything a third of a second late.
    fn think(&mut self, s: &Sim, plan: Plan) -> Input {
        self.seen.push_back(s.w);
        if self.seen.len() > LATE {
            self.seen.pop_front();
        }
        let old = self.seen[0];
        let me = s.r().pos;
        self.pressed = self.pressed.saturating_sub(1);
        self.wait = self.wait.saturating_sub(1);
        if s.phase != Phase::Raid {
            return Input::default();
        }
        let home = Input {
            aim: Default::default(),
            stick: v2(-1.0, 0.0),
            touch: s.r().act == Act::Struggle && s.tick % 16 < 4,
            dodge: false,
        };
        if s.r().act == Act::Struggle || s.stake() > 0 || s.time > 22.0 {
            return home;
        }
        let bait = matches!(plan, Plan::ReachForCorner | Plan::FeintFirst);
        let to = |p: V2| ((p - me) * 2.0).clamp_len(1.0);
        let tap = |d: &mut Drill, stick: V2, rest: u32| {
            if d.wait == 0 {
                d.pressed = 4;
                d.wait = rest;
            }
            Input {
                aim: Default::default(),
                stick,
                touch: d.pressed > 0,
                dodge: false,
            }
        };
        if bait {
            // Nobody bites in the first seconds: both plans wait for their nerves to go.
            if s.time < 11.0 {
                return Input {
                    stick: to(v2(2.4, self.side)),
                    ..Input::default()
                };
            }
            let Some(lead) = usize::try_from(old.squad.lead)
                .ok()
                .filter(|_| old.squad.play == Play::Bait || self.met)
            else {
                return Input {
                    stick: to(v2(4.6, self.side * 2.6)),
                    ..Input::default()
                };
            };
            self.met = true;
            let off = old
                .defenders()
                .filter(|&i| old.p[i].act == Act::Stagger && old.p[i].active())
                .find(|&i| (s.p[i].pos - me).len() < 2.4);
            if off.is_some() {
                self.wait = self.wait.min(6);
            }
            return match (plan, off) {
                (Plan::FeintFirst, Some(i)) if (s.p[i].pos - me).len() < T.touch_range => {
                    tap(self, v2(0.0, 0.0), 12)
                }
                (Plan::FeintFirst, Some(i)) => Input {
                    stick: to(s.p[i].pos),
                    ..Input::default()
                },
                (Plan::FeintFirst, None)
                    if (s.p[lead].pos - me).len() < 3.4 && s.mark_now() < 0 =>
                {
                    tap(self, V2::ZERO, 150)
                }
                (Plan::FeintFirst, None) => Input {
                    stick: to(v2(4.7, self.side * 2.4)),
                    ..Input::default()
                },
                _ if s.mark_now() == lead as i8 => tap(self, to(s.p[lead].pos), 40),
                _ => Input {
                    stick: to(s.p[lead].pos),
                    ..Input::default()
                },
            };
        }
        self.under |= s.r().act == Act::Slide;
        if self.under && s.r().act != Act::Slide {
            return home;
        }
        let squeezed = old.squad.play == Play::Squeeze;
        self.met |= squeezed;
        if self.met && plan == Plan::CutInside {
            return if me.z.abs() > 1.8 {
                Input {
                    stick: v2(-0.6, -0.8 * me.z.signum()),
                    ..Input::default()
                }
            } else {
                home
            };
        }
        let coming = old.defenders().any(|i| {
            matches!(old.p[i].act, Act::Windup) && old.p[i].act_t > old.p[i].act_span - 0.45
        });
        Input {
            aim: Default::default(),
            stick: to(v2(4.7, self.side * 4.2)),
            touch: false,
            dodge: plan == Plan::Dubki && coming && s.tick % 8 < 4,
        }
    }
}

fn drill(plan: Plan, level: Difficulty) -> (usize, f32, f32) {
    let (mut met, mut won, mut lost) = (0, 0, 0);
    for k in 1..=RAIDS {
        let mut s = raid(k, level, 7);
        let mut d = Drill {
            seen: VecDeque::new(),
            pressed: 0,
            wait: 0,
            side: if k % 2 == 0 { 1.0 } else { -1.0 },
            met: false,
            under: false,
        };
        while !matches!(s.phase, Phase::Result | Phase::Over) {
            let mut inputs = NOBODY;
            inputs[s.raider as usize] = Some(d.think(&s, plan));
            s.step(&inputs);
        }
        met += d.met as usize;
        won += (d.met && s.outcome == Outcome::Escape) as usize;
        lost += (d.met && !matches!(s.outcome, Outcome::Escape | Outcome::Empty)) as usize;
    }
    (met, won as f32 / met as f32, lost as f32 / met as f32)
}

#[test]
fn bait_punishes_the_reach_and_a_feint_first_beats_it() {
    let (met, got, caught) = drill(Plan::ReachForCorner, Difficulty::Normal);
    let (_, won, lost) = drill(Plan::FeintFirst, Difficulty::Normal);
    println!(
        "bait: reach met {met} won {got:.2} lost {caught:.2}, feint won {won:.2} lost {lost:.2}"
    );
    assert!(met > RAIDS as usize * 3 / 4);
    assert!(caught > 0.5 && lost < caught - 0.2 && won > lost);
}

#[test]
fn squeeze_pens_him_and_cutting_inside_or_going_under_beats_it() {
    let (met, _, caught) = drill(Plan::HugTheLine, Difficulty::Normal);
    let (_, _, inside) = drill(Plan::CutInside, Difficulty::Normal);
    let (_, _, under) = drill(Plan::Dubki, Difficulty::Normal);
    println!("squeeze: hug met {met} lost {caught:.2}, inside {inside:.2}, dubki {under:.2}");
    assert!(met > RAIDS as usize * 3 / 4);
    assert!(caught > 0.6 && inside < caught - 0.3 && under < caught - 0.2);
}

#[test]
fn a_dash_is_there_to_be_dodged() {
    let pick = |v: &[Tally], p: Play| -> f32 {
        share(
            &v.iter()
                .filter(|t| t.plays.contains(&p))
                .collect::<Vec<_>>(),
            Tally::lost,
        )
    };
    let (with, without) = (
        all(Style::Decent, Difficulty::Normal, 7),
        all(Style::Hands, Difficulty::Normal, 7),
    );
    let (a, b) = (pick(&with, Play::Dash), pick(&without, Play::Dash));
    println!("dash: dodging loses {a:.2}, not {b:.2}");
    assert!(a < b - 0.15);
}

#[test]
fn the_gate_shuts_on_a_man_who_waits() {
    let pick = |v: &[Tally]| -> f32 {
        share(
            &v.iter()
                .filter(|t| t.plays.contains(&Play::Gate))
                .collect::<Vec<_>>(),
            Tally::lost,
        )
    };
    let (early, late) = (
        pick(&all(Style::Decent, Difficulty::Normal, 7)),
        pick(&all(Style::Dawdler, Difficulty::Normal, 7)),
    );
    println!("gate: early loses {early:.2}, late {late:.2}");
    assert!(early < late - 0.15);
}

#[test]
fn the_box_goes_together_and_patience_beats_it() {
    let good = all(Style::Decent, Difficulty::Normal, 3);
    let rash = all(Style::Masher, Difficulty::Normal, 3);
    let (a, b) = (
        share(&good.iter().collect::<Vec<_>>(), Tally::lost),
        share(&rash.iter().collect::<Vec<_>>(), Tally::lost),
    );
    println!("box: patient loses {a:.2}, rash {b:.2}");
    assert!(good.iter().all(|t| t.plays.first() == Some(&Play::Box)));
    assert!(a < b - 0.1);
    let together = good.iter().filter(|t| t.tackles >= 2).count();
    assert!(together > good.len() / 4, "{together}");
}

#[test]
fn a_tell_can_be_read() {
    for (level, least) in [
        (Difficulty::Easy, 30.0),
        (Difficulty::Normal, 26.0),
        (Difficulty::Hard, 24.0),
    ] {
        assert!(T.level(level).windup * 60.0 >= least);
        // A hold taken from the front of a free raider was shown for that long, unless he put his own hand in it.
        let tells: Vec<u32> = all(Style::Tourist, level, 7)
            .iter()
            .flat_map(|t| t.tells.clone())
            .collect();
        assert!(tells.iter().all(|&t| t as f32 >= least - 1.0), "{tells:?}");
    }
}

#[test]
fn nobody_walks_to_the_bonus_line_for_nothing() {
    for level in Difficulty::ALL {
        let lost = |style| {
            share(
                &all(style, *level, 7).iter().collect::<Vec<_>>(),
                Tally::lost,
            )
        };
        let (hunter, patient) = (lost(Style::Bonus), lost(Style::Decent));
        println!(
            "bonus: {} hunter loses {hunter:.2}, patient {patient:.2}",
            level.name()
        );
        assert!(hunter > patient + 0.15);
    }
}

#[test]
fn every_play_is_called_against_ordinary_raiders() {
    for level in [Difficulty::Normal, Difficulty::Hard] {
        for (play, men, least) in [
            (Play::Bait, 7, 0.5),
            (Play::Squeeze, 7, 0.04),
            (Play::Dash, 7, 0.2),
            (Play::Gate, 7, 0.3),
            (Play::Box, 3, 0.99),
        ] {
            let met = share(
                &all(Style::Decent, level, men).iter().collect::<Vec<_>>(),
                |t| t.plays.contains(&play),
            );
            assert!(met >= least, "{} {} {met:.2}", level.name(), play.name());
        }
    }
}
