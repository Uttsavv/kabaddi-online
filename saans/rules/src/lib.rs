//! Standard-style kabaddi scoring. Pure state: one [`RaidFacts`] in, one [`Verdict`] out.

use std::collections::VecDeque;

pub const SQUAD: usize = 7;

pub mod mat {
    pub const HALF_LENGTH: f32 = 6.5;
    pub const HALF_WIDTH: f32 = 5.0;
    pub const LOBBY: f32 = 1.0;
    pub const PLAY_HALF_WIDTH: f32 = HALF_WIDTH - LOBBY;
    pub const BAULK: f32 = 3.75;
    pub const BONUS: f32 = BAULK + 1.0;
}

pub const RAID_SECONDS: f32 = 30.0;
const BONUS_MIN_DEFENDERS: usize = 6;
const SUPER_TACKLE_MAX_DEFENDERS: usize = 3;
const SUPER_RAID_POINTS: u32 = 3;
const DO_OR_DIE_AFTER: u8 = 2;
const ALL_OUT_POINTS: u32 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Home,
    Away,
}

impl Side {
    pub const BOTH: [Side; 2] = [Side::Home, Side::Away];

    #[must_use]
    pub fn other(self) -> Side {
        match self {
            Side::Home => Side::Away,
            Side::Away => Side::Home,
        }
    }

    #[must_use]
    pub fn index(self) -> usize {
        match self {
            Side::Home => 0,
            Side::Away => 1,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Players(u8);

impl Players {
    pub const ALL: Players = Players((1 << SQUAD) - 1);

    #[must_use]
    pub fn has(self, player: usize) -> bool {
        self.0 & (1 << player) != 0
    }

    pub fn insert(&mut self, player: usize) {
        debug_assert!(player < SQUAD);
        self.0 |= 1 << player;
    }

    pub fn remove(&mut self, player: usize) {
        self.0 &= !(1 << player);
    }

    #[must_use]
    pub fn count(self) -> usize {
        self.0.count_ones() as usize
    }

    #[must_use]
    pub fn is_empty(self) -> bool {
        self.0 == 0
    }

    pub fn iter(self) -> impl Iterator<Item = usize> {
        (0..SQUAD).filter(move |&p| self.has(p))
    }
}

impl FromIterator<usize> for Players {
    fn from_iter<I: IntoIterator<Item = usize>>(iter: I) -> Self {
        let mut set = Players::default();
        iter.into_iter().for_each(|p| set.insert(p));
        set
    }
}

#[derive(Clone, Debug)]
pub struct Team {
    pub score: u32,
    on_mat: Players,
    bench: VecDeque<usize>,
    empty_raids: u8,
}

impl Team {
    fn new() -> Self {
        Team {
            score: 0,
            on_mat: Players::ALL,
            bench: VecDeque::new(),
            empty_raids: 0,
        }
    }

    #[must_use]
    pub fn on_mat(&self) -> Players {
        self.on_mat
    }

    fn send_out(&mut self, player: usize) {
        if self.on_mat.has(player) {
            self.on_mat.remove(player);
            self.bench.push_back(player);
        }
    }

    fn revive(&mut self, count: usize) -> Players {
        let back: Players = self.bench.drain(..count.min(self.bench.len())).collect();
        back.iter().for_each(|p| self.on_mat.insert(p));
        back
    }

    fn refill(&mut self) {
        self.bench.clear();
        self.on_mat = Players::ALL;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ending {
    ReachedHome,
    Tackled,
    SteppedOut,
    LostBreath,
}

#[derive(Clone, Copy, Debug)]
pub struct RaidFacts {
    pub raider: usize,
    pub touched: Players,
    pub defenders_stepped_out: Players,
    pub crossed_baulk: bool,
    pub crossed_bonus: bool,
    pub ending: Ending,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Headline {
    Touch,
    BonusOnly,
    SuperRaid,
    Tackle,
    SuperTackle,
    RaiderOut,
    Empty,
    DoOrDieFailed,
    NoBaulk,
}

#[derive(Clone, Copy, Debug)]
pub struct Verdict {
    pub raiders: Side,
    pub headline: Headline,
    pub raid_points: u32,
    pub defence_points: u32,
    pub bonus: bool,
    pub all_out: Option<Side>,
    pub revived: [Players; 2],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Half(u8),
    TieBreak,
    GoldenRaid,
    Finished { winner: Option<Side> },
}

#[derive(Clone, Copy, Debug)]
pub struct Format {
    pub raids_per_half: u16,
    pub tie_break_raids: u16,
}

#[derive(Clone, Debug)]
pub struct Match {
    format: Format,
    teams: [Team; 2],
    stage: Stage,
    raids_in_stage: u16,
    first_raider: Side,
}

impl Match {
    #[must_use]
    pub fn new(format: Format, first_raider: Side) -> Self {
        Match {
            format,
            teams: [Team::new(), Team::new()],
            stage: Stage::Half(1),
            raids_in_stage: 0,
            first_raider,
        }
    }

    #[must_use]
    pub fn team(&self, side: Side) -> &Team {
        &self.teams[side.index()]
    }

    #[must_use]
    pub fn stage(&self) -> Stage {
        self.stage
    }

    #[must_use]
    pub fn raiders(&self) -> Side {
        let second_half = self.stage == Stage::Half(2);
        if self.raids_in_stage.is_multiple_of(2) != second_half {
            self.first_raider
        } else {
            self.first_raider.other()
        }
    }

    #[must_use]
    pub fn raids_left_in_stage(&self) -> u16 {
        self.stage_length().saturating_sub(self.raids_in_stage)
    }

    #[must_use]
    pub fn is_do_or_die(&self) -> bool {
        !self.shootout() && self.team(self.raiders()).empty_raids >= DO_OR_DIE_AFTER
    }

    #[must_use]
    pub fn bonus_available(&self) -> bool {
        self.shootout() || self.team(self.raiders().other()).on_mat.count() >= BONUS_MIN_DEFENDERS
    }

    #[must_use]
    pub fn super_tackle_on(&self) -> bool {
        !self.shootout()
            && self.team(self.raiders().other()).on_mat.count() <= SUPER_TACKLE_MAX_DEFENDERS
    }

    /// In a tie-break the baulk line doubles as the bonus line.
    #[must_use]
    pub fn bonus_line(&self) -> f32 {
        if self.shootout() {
            mat::BAULK
        } else {
            mat::BONUS
        }
    }

    fn shootout(&self) -> bool {
        matches!(self.stage, Stage::TieBreak | Stage::GoldenRaid)
    }

    fn stage_length(&self) -> u16 {
        match self.stage {
            Stage::Half(_) => self.format.raids_per_half * 2,
            Stage::TieBreak => self.format.tie_break_raids * 2,
            Stage::GoldenRaid => u16::MAX,
            Stage::Finished { .. } => 0,
        }
    }

    pub fn settle(&mut self, facts: &RaidFacts) -> Verdict {
        let raiders = self.raiders();
        let defenders = raiders.other();
        let do_or_die = self.is_do_or_die();
        let super_tackle = self.super_tackle_on();
        let bonus = self.bonus_available() && facts.crossed_bonus;
        let home = facts.ending == Ending::ReachedHome;

        let touches = if home {
            facts.touched
        } else {
            Players::default()
        };
        let mut out = touches;
        facts
            .defenders_stepped_out
            .iter()
            .for_each(|p| out.insert(p));
        let out_count = u32::try_from(out.count()).unwrap_or(0);
        let raid_points = out_count + u32::from(bonus);

        let (headline, raider_lost, defence_points) = match facts.ending {
            Ending::Tackled if super_tackle => (Headline::SuperTackle, true, 2),
            Ending::Tackled => (Headline::Tackle, true, 1),
            Ending::SteppedOut | Ending::LostBreath => (Headline::RaiderOut, true, 1),
            Ending::ReachedHome if raid_points >= SUPER_RAID_POINTS => {
                (Headline::SuperRaid, false, 0)
            }
            Ending::ReachedHome if !out.is_empty() => (Headline::Touch, false, 0),
            Ending::ReachedHome if bonus => (Headline::BonusOnly, false, 0),
            Ending::ReachedHome if !facts.crossed_baulk => (Headline::NoBaulk, true, 1),
            Ending::ReachedHome if do_or_die => (Headline::DoOrDieFailed, true, 1),
            Ending::ReachedHome => (Headline::Empty, false, 0),
        };

        self.teams[raiders.index()].score += raid_points;
        self.teams[defenders.index()].score += defence_points;
        self.teams[raiders.index()].empty_raids = if headline == Headline::Empty {
            self.teams[raiders.index()].empty_raids + 1
        } else {
            0
        };

        let mut revived = [Players::default(); 2];
        let mut all_out = None;
        if !self.shootout() {
            out.iter()
                .for_each(|p| self.teams[defenders.index()].send_out(p));
            if raider_lost {
                self.teams[raiders.index()].send_out(facts.raider);
            }
            for side in Side::BOTH {
                if self.team(side).on_mat.is_empty() {
                    self.teams[side.index()].refill();
                    self.teams[side.other().index()].score += ALL_OUT_POINTS;
                    all_out = Some(side);
                }
            }
            revived[raiders.index()] = self.teams[raiders.index()].revive(out.count());
            revived[defenders.index()] =
                self.teams[defenders.index()].revive(usize::from(raider_lost));
        }

        self.advance(raid_points, defence_points);
        Verdict {
            raiders,
            headline,
            raid_points,
            defence_points,
            bonus,
            all_out,
            revived,
        }
    }

    fn leader(&self) -> Option<Side> {
        let [home, away] = &self.teams;
        match home.score.cmp(&away.score) {
            std::cmp::Ordering::Greater => Some(Side::Home),
            std::cmp::Ordering::Less => Some(Side::Away),
            std::cmp::Ordering::Equal => None,
        }
    }

    fn advance(&mut self, raid_points: u32, defence_points: u32) {
        self.raids_in_stage += 1;
        let done = self.raids_in_stage >= self.stage_length();
        let next = match self.stage {
            Stage::Half(1) if done => Stage::Half(2),
            Stage::Half(_) if done => match self.leader() {
                Some(side) => Stage::Finished { winner: Some(side) },
                None => {
                    self.teams.iter_mut().for_each(Team::refill);
                    Stage::TieBreak
                }
            },
            Stage::TieBreak if done => match self.leader() {
                Some(side) => Stage::Finished { winner: Some(side) },
                None => Stage::GoldenRaid,
            },
            Stage::GoldenRaid if raid_points != defence_points => Stage::Finished {
                winner: self.leader(),
            },
            Stage::Half(_) | Stage::TieBreak | Stage::GoldenRaid | Stage::Finished { .. } => return,
        };
        self.stage = next;
        self.raids_in_stage = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORMAT: Format = Format {
        raids_per_half: 50,
        tie_break_raids: 5,
    };

    fn game() -> Match {
        Match::new(FORMAT, Side::Home)
    }

    fn raid(ending: Ending, touched: &[usize]) -> RaidFacts {
        RaidFacts {
            raider: 0,
            touched: touched.iter().copied().collect(),
            defenders_stepped_out: Players::default(),
            crossed_baulk: true,
            crossed_bonus: false,
            ending,
        }
    }

    fn with_bonus(mut facts: RaidFacts) -> RaidFacts {
        facts.crossed_bonus = true;
        facts
    }

    fn scores(m: &Match) -> [u32; 2] {
        [m.team(Side::Home).score, m.team(Side::Away).score]
    }

    #[test]
    fn touch_scores_only_when_the_raider_gets_home() {
        let mut m = game();
        assert_eq!(
            m.settle(&raid(Ending::ReachedHome, &[1, 2])).headline,
            Headline::Touch
        );
        assert_eq!(scores(&m), [2, 0]);
        assert_eq!(m.team(Side::Away).on_mat().count(), 5);

        let mut m = game();
        m.settle(&raid(Ending::Tackled, &[1, 2]));
        assert_eq!(scores(&m), [0, 1]);
        assert_eq!(m.team(Side::Away).on_mat().count(), 7);
        assert_eq!(m.team(Side::Home).on_mat().count(), 6);
    }

    #[test]
    fn bonus_needs_six_defenders_and_never_revives() {
        let mut m = game();
        m.teams[0].send_out(5);
        m.settle(&with_bonus(raid(Ending::ReachedHome, &[])));
        assert_eq!(scores(&m), [1, 0]);
        assert_eq!(m.team(Side::Home).on_mat().count(), 6);

        let mut m = game();
        m.teams[1].send_out(0);
        m.teams[1].send_out(1);
        assert!(!m.bonus_available());
        m.settle(&with_bonus(raid(Ending::ReachedHome, &[])));
        assert_eq!(scores(&m), [0, 0]);
    }

    #[test]
    fn a_caught_raider_keeps_the_bonus() {
        let mut m = game();
        m.settle(&with_bonus(raid(Ending::Tackled, &[])));
        assert_eq!(scores(&m), [1, 1]);
    }

    #[test]
    fn super_raid_counts_touches_plus_bonus() {
        let mut m = game();
        let v = m.settle(&with_bonus(raid(Ending::ReachedHome, &[3, 4])));
        assert_eq!((v.headline, v.raid_points), (Headline::SuperRaid, 3));
    }

    #[test]
    fn super_tackle_pays_two_but_revives_one() {
        let mut m = game();
        (0..4).for_each(|p| m.teams[1].send_out(p));
        let v = m.settle(&raid(Ending::Tackled, &[]));
        assert_eq!(v.headline, Headline::SuperTackle);
        assert_eq!(scores(&m), [0, 2]);
        assert_eq!(m.team(Side::Away).on_mat().count(), 4);
        assert!(
            m.team(Side::Away).on_mat().has(0),
            "first out is first back"
        );
    }

    #[test]
    fn third_empty_raid_is_do_or_die() {
        let mut m = game();
        for _ in 0..2 {
            assert!(!m.is_do_or_die());
            assert_eq!(
                m.settle(&raid(Ending::ReachedHome, &[])).headline,
                Headline::Empty
            );
            m.settle(&raid(Ending::ReachedHome, &[]));
        }
        assert!(m.is_do_or_die());
        let v = m.settle(&raid(Ending::ReachedHome, &[]));
        assert_eq!(v.headline, Headline::DoOrDieFailed);
        assert_eq!(scores(&m), [0, 1]);
        assert_eq!(m.teams[0].empty_raids, 0);
    }

    #[test]
    fn returning_without_crossing_the_baulk_line_is_out() {
        let mut m = game();
        let mut facts = raid(Ending::ReachedHome, &[]);
        facts.crossed_baulk = false;
        assert_eq!(m.settle(&facts).headline, Headline::NoBaulk);
        assert_eq!(scores(&m), [0, 1]);
        facts.touched.insert(3);
        assert_eq!(m.settle(&facts).headline, Headline::Touch);
    }

    #[test]
    fn all_out_pays_two_and_brings_everyone_back() {
        let mut m = game();
        (0..5).for_each(|p| m.teams[1].send_out(p));
        let v = m.settle(&raid(Ending::ReachedHome, &[5, 6]));
        assert_eq!(v.all_out, Some(Side::Away));
        assert_eq!(scores(&m), [4, 0]);
        assert_eq!(m.team(Side::Away).on_mat(), Players::ALL);
    }

    #[test]
    fn losing_the_last_raider_is_an_all_out_too() {
        let mut m = game();
        (1..7).for_each(|p| m.teams[0].send_out(p));
        let v = m.settle(&raid(Ending::LostBreath, &[]));
        assert_eq!(v.all_out, Some(Side::Home));
        assert_eq!(scores(&m), [0, 3]);
    }

    #[test]
    fn defender_stepping_out_gives_a_point_even_if_the_raider_falls() {
        let mut m = game();
        let mut facts = raid(Ending::Tackled, &[]);
        facts.defenders_stepped_out.insert(6);
        m.settle(&facts);
        assert_eq!(scores(&m), [1, 1]);
        assert!(!m.team(Side::Away).on_mat().has(6) || m.team(Side::Away).bench.is_empty());
    }

    #[test]
    fn raids_alternate_and_the_other_side_opens_the_second_half() {
        let mut m = Match::new(
            Format {
                raids_per_half: 1,
                tie_break_raids: 5,
            },
            Side::Home,
        );
        let mut order = vec![];
        for _ in 0..4 {
            order.push(m.raiders());
            m.settle(&raid(Ending::ReachedHome, &[1]));
        }
        assert_eq!(order, [Side::Home, Side::Away, Side::Away, Side::Home]);
        assert_eq!(m.stage(), Stage::TieBreak);
    }

    #[test]
    fn tie_break_uses_the_baulk_line_and_nobody_leaves() {
        let mut m = game();
        m.stage = Stage::TieBreak;
        assert!((m.bonus_line() - mat::BAULK).abs() < f32::EPSILON);
        m.settle(&with_bonus(raid(Ending::Tackled, &[])));
        assert_eq!(m.team(Side::Home).on_mat(), Players::ALL);
        for _ in 0..9 {
            m.settle(&raid(Ending::ReachedHome, &[1]));
        }
        assert_eq!(scores(&m), [5, 6]);
        assert_eq!(
            m.stage(),
            Stage::Finished {
                winner: Some(Side::Away)
            }
        );
    }

    #[test]
    fn golden_raid_ends_on_the_first_lead() {
        let mut m = game();
        m.stage = Stage::GoldenRaid;
        m.settle(&raid(Ending::ReachedHome, &[]));
        assert_eq!(m.stage(), Stage::GoldenRaid);
        m.settle(&raid(Ending::Tackled, &[]));
        assert_eq!(
            m.stage(),
            Stage::Finished {
                winner: Some(Side::Home)
            }
        );
    }

    #[test]
    fn nobody_is_ever_lost_or_duplicated() {
        let mut m = game();
        let mut seed = 7_u32;
        let mut roll = |n: u32| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) % n
        };
        while !matches!(m.stage(), Stage::Finished { .. }) {
            let raider = m
                .team(m.raiders())
                .on_mat()
                .iter()
                .next()
                .expect("a raider");
            let defenders = m.team(m.raiders().other()).on_mat();
            let ending = [
                Ending::ReachedHome,
                Ending::Tackled,
                Ending::SteppedOut,
                Ending::LostBreath,
            ][roll(4) as usize];
            m.settle(&RaidFacts {
                raider,
                touched: defenders.iter().filter(|_| roll(3) == 0).collect(),
                defenders_stepped_out: defenders.iter().filter(|_| roll(12) == 0).collect(),
                crossed_baulk: roll(4) > 0,
                crossed_bonus: roll(3) == 0,
                ending,
            });
            for side in Side::BOTH {
                let team = m.team(side);
                assert_eq!(team.on_mat.count() + team.bench.len(), SQUAD);
                assert!(!team.on_mat.is_empty());
                assert!(team.bench.iter().all(|&p| !team.on_mat.has(p)));
            }
        }
    }
}
