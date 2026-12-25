use crate::moves::{Act, Input, Level};
use crate::raid::{Event, Raid, Seat, Setup, TICK};
use crate::rng::Rng;
use crate::roster::athlete_of;
use saans_rules::{Format, Match, Side, Stage, Verdict};

pub const INTRO_SECONDS: f32 = 2.6;
pub const AFTERMATH_SECONDS: f32 = 3.4;

#[derive(Clone, Copy, Debug)]
pub enum Phase {
    Intro { t: f32 },
    Live,
    Aftermath { t: f32, verdict: Verdict },
    Finished { winner: Option<Side> },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Signal {
    RaidReady,
    Raid(Event),
    Scored,
    MatchOver,
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub level: Level,
    pub format: Format,
    pub player: Option<Side>,
    pub seed: u32,
}

#[derive(Clone, Debug)]
pub struct Bout {
    pub options: Options,
    pub game: Match,
    pub raid: Raid,
    pub phase: Phase,
    rng: Rng,
    last_raider: [Option<usize>; 2],
}

impl Bout {
    #[must_use]
    pub fn new(options: Options) -> Self {
        let mut rng = Rng::new(options.seed);
        let game = Match::new(options.format, Side::Home);
        let mut last_raider = [None; 2];
        let raid = Self::next_raid(&game, &options, &mut last_raider, [0.0; 2], &mut rng);
        Bout {
            options,
            game,
            raid,
            phase: Phase::Intro { t: 0.0 },
            rng,
            last_raider,
        }
    }

    fn next_raid(
        game: &Match,
        options: &Options,
        last: &mut [Option<usize>; 2],
        focus: [f32; 2],
        rng: &mut Rng,
    ) -> Raid {
        let raiders = game.raiders();
        let previous = last[raiders.index()];
        let rating = |p: usize| {
            let a = athlete_of(raiders, p);
            a.speed + a.reach - if previous == Some(p) { 0.12 } else { 0.0 }
        };
        let raider = game
            .team(raiders)
            .on_mat()
            .iter()
            .max_by(|&a, &b| rating(a).total_cmp(&rating(b)))
            .unwrap_or(0);
        last[raiders.index()] = Some(raider);
        Raid::new(Setup {
            raiders,
            raider,
            defenders: game.team(raiders.other()).on_mat(),
            bonus_line: game.bonus_available().then(|| game.bonus_line()),
            do_or_die: game.is_do_or_die(),
            level: options.level,
            seat: match options.player {
                Some(side) if side == raiders => Seat::Raider,
                Some(_) => Seat::Defence,
                None => Seat::Nobody,
            },
            focus,
            seed: (rng.unit() * 1e9) as u32,
        })
    }

    pub fn skip(&mut self) {
        match &mut self.phase {
            Phase::Intro { t } => *t = t.max(INTRO_SECONDS - 0.2),
            Phase::Aftermath { t, .. } if *t > 0.8 => *t = AFTERMATH_SECONDS,
            Phase::Aftermath { .. } | Phase::Live | Phase::Finished { .. } => {}
        }
    }

    pub fn step(&mut self, input: Input) -> Vec<Signal> {
        match self.phase {
            Phase::Intro { t } => {
                self.phase = if t >= INTRO_SECONDS {
                    Phase::Live
                } else {
                    Phase::Intro { t: t + TICK }
                };
                if t == 0.0 {
                    vec![Signal::RaidReady]
                } else {
                    vec![]
                }
            }
            Phase::Live => {
                let mut signals = vec![];
                if self.raid.setup.seat == Seat::Defence
                    && matches!(input.act, Some(act) if act != Act::Zone)
                    && let Some(beat) = self.raid.defence_pulse()
                {
                    signals.push(Signal::Raid(beat));
                }
                signals.extend(self.raid.step(input).into_iter().map(Signal::Raid));
                if let Some(ending) = self.raid.ending {
                    let verdict = self.game.settle(&self.raid.facts(ending));
                    self.phase = Phase::Aftermath { t: 0.0, verdict };
                    signals.push(Signal::Scored);
                }
                signals
            }
            Phase::Aftermath { t, verdict } => {
                if t < AFTERMATH_SECONDS {
                    self.phase = Phase::Aftermath {
                        t: t + TICK,
                        verdict,
                    };
                    return vec![];
                }
                if let Stage::Finished { winner } = self.game.stage() {
                    self.phase = Phase::Finished { winner };
                    return vec![Signal::MatchOver];
                }
                self.raid = Self::next_raid(
                    &self.game,
                    &self.options,
                    &mut self.last_raider,
                    self.raid.focus,
                    &mut self.rng,
                );
                self.phase = Phase::Intro { t: 0.0 };
                vec![]
            }
            Phase::Finished { .. } => vec![],
        }
    }
}
