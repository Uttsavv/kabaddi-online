use super_sim::kinds::*;
use super_sim::math::{V2, v2};
use super_sim::tune::T;
use super_sim::view::{self, VIEW_LEN};
use super_sim::world::*;
use super_sim::{Config, Input};

const STILL: [Option<Input>; PLAYERS] = [Some(Input { stick: V2::ZERO, attack: false, evade: false, awaken: false }); PLAYERS];
const ROBOTS: [Option<Input>; PLAYERS] = [None; PLAYERS];

fn config(seed: u32, mode: Mode, defenders: u8) -> Config {
    Config { seed, difficulty: Difficulty::Normal, skill: Skill::Expert, mode, defenders, raider_slot: 0 }
}

/// A raid under way where nobody moves unless told to.
fn quiet(mode: Mode, defenders: u8) -> Sim {
    let mut s = Sim::new(config(1, mode, defenders));
    while s.phase == Phase::Intro {
        s.step(&STILL);
    }
    s
}

fn put(s: &mut Sim, who: usize, at: V2) {
    s.w.p[who].pos = at;
    s.w.p[who].vel = V2::ZERO;
}

fn run(s: &mut Sim, inputs: &[Option<Input>; PLAYERS], ticks: usize) -> Vec<Event> {
    let mut seen = vec![];
    for _ in 0..ticks {
        s.step(inputs);
        seen.extend_from_slice(&s.events[..s.event_count]);
    }
    seen
}

fn has(events: &[Event], kind: EventKind) -> bool {
    events.iter().any(|e| e.kind == kind)
}

fn cross(s: &mut Sim) {
    put(s, 0, v2(1.0, 0.0));
    s.step(&STILL);
    assert!(s.crossed);
}

/// Marks `n` defenders touched the way a strike would, without the flying.
fn touch(s: &mut Sim, n: usize) {
    for i in 7..7 + n {
        s.w.p[i].touched = true;
        s.w.p[i].spent = true;
    }
    s.w.tags = n as u8;
    s.w.lobbies = true;
}

fn go_home(s: &mut Sim) -> Event {
    put(s, 0, v2(0.0, 0.0));
    let events = run(s, &STILL, 1);
    *events.iter().find(|e| e.kind == EventKind::RaidEnd).expect("the raid ends at the midline")
}

fn press(who: usize, attack: bool, evade: bool) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[who] = Some(Input { attack, evade, ..Input::default() });
    inputs
}

fn wind_up(s: &mut Sim, who: usize, from: V2) {
    put(s, who, from);
    s.w.p[who].yaw = (s.r().pos - from).yaw();
    s.step(&press(who, true, false));
    assert_eq!(s.p[who].act, Act::Windup);
}

#[test]
fn bonus_needs_six_defenders_and_no_touch() {
    for (defenders, touched, expect) in [(7, 0, true), (6, 0, true), (5, 0, false), (7, 1, false)] {
        let mut s = quiet(Mode::Raid, defenders);
        cross(&mut s);
        touch(&mut s, touched);
        put(&mut s, 0, v2(5.0, 1.9));
        s.step(&STILL);
        assert_eq!(s.bonus, expect, "{defenders} defenders, {touched} touched");
    }
}

#[test]
fn stepping_back_untested_is_not_a_raid() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(-0.5, 0.0));
    s.step(&STILL);
    assert_eq!(s.phase, Phase::Raid);
    assert!(!s.crossed);
}

#[test]
fn baulk_then_home_is_empty_and_the_third_is_do_or_die() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 2.2));
    s.step(&STILL);
    assert_eq!(go_home(&mut s).outcome, Outcome::Empty);
    assert_eq!(s.score, [0, 0]);

    let mut s = quiet(Mode::Match, 7);
    s.w.do_or_die = true;
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 2.2));
    s.step(&STILL);
    assert_eq!(go_home(&mut s).outcome, Outcome::Out);
    assert_eq!(s.score, [0, 1]);
}

#[test]
fn lobbies_open_on_contact() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(1.0, 4.4));
    s.step(&STILL);
    assert_eq!((s.phase, s.outcome), (Phase::Result, Outcome::Out));

    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    touch(&mut s, 1);
    put(&mut s, 0, v2(1.0, 4.4));
    s.step(&STILL);
    assert_eq!(s.phase, Phase::Raid);
    put(&mut s, 0, v2(1.0, 5.1));
    s.step(&STILL);
    assert_eq!(s.outcome, Outcome::Out);
}

#[test]
fn three_points_is_a_super_raid_and_revives() {
    let mut s = quiet(Mode::Match, 7);
    s.w.outs[0][0] = 3;
    s.w.outs[0][1] = 4;
    s.w.out_count[0] = 2;
    cross(&mut s);
    touch(&mut s, 3);
    let end = go_home(&mut s);
    assert!(end.super_raid);
    assert_eq!((end.count, s.score), (3, [3, 0]));
    assert_eq!(s.out_count, [0, 3]);
}

#[test]
fn all_out_is_worth_two_and_brings_everyone_back() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    touch(&mut s, 7);
    assert_eq!(go_home(&mut s).count, 9);
    assert_eq!(s.out_count, [0, 0]);
}

#[test]
fn a_defender_over_the_line_is_out() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    s.w.p[9].go(Act::Whiff);
    s.w.p[9].act_span = 1.0;
    put(&mut s, 9, v2(3.0, 4.3));
    s.step(&STILL);
    assert!(s.p[9].spent);
    assert_eq!(go_home(&mut s).count, 1);
    assert_eq!(s.out_count, [0, 1]);
}

#[test]
fn breath_runs_out() {
    let mut s = quiet(Mode::Raid, 7);
    let events = run(&mut s, &STILL, (T.breath * 60.0) as usize + 5);
    assert!(events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Breathless));
    assert_eq!(s.score, [0, 1]);
}

#[test]
fn a_super_tackle_needs_three_or_fewer() {
    for (defenders, points) in [(3, 2), (4, 1)] {
        let mut s = quiet(Mode::Raid, defenders);
        cross(&mut s);
        let who = (7..14).find(|&i| s.p[i].on_mat).unwrap();
        put(&mut s, 0, v2(3.2, 1.8));
        wind_up(&mut s, who, v2(4.3, 1.8));
        let events = run(&mut s, &STILL, 400);
        assert!(has(&events, EventKind::Grab));
        let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
        assert_eq!((end.outcome, end.count, end.super_tackle), (Outcome::Caught, points, points == 2));
    }
}

#[test]
fn reaching_the_line_while_held_scores() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(1.1, 0.0));
    wind_up(&mut s, 9, v2(2.0, 0.0));
    let mut home = STILL;
    home[0] = Some(Input { stick: v2(-1.0, 0.0), ..Input::default() });
    let mut events = run(&mut s, &STILL, 40);
    events.extend(run(&mut s, &home, 200));
    let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
    assert!(has(&events, EventKind::Grab));
    assert_eq!((end.outcome, end.count), (Outcome::Escape, 1));
}

#[test]
fn a_tap_touches_within_a_fifth_of_a_second() {
    for (d, z) in [(1.0, 0.0), (1.6, 0.5), (2.1, 0.0), (0.9, 1.4)] {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        let who = (7..14).find(|&i| s.p[i].on_mat).unwrap();
        put(&mut s, 0, v2(2.0, 0.0));
        put(&mut s, who, v2(2.0 + d, z));
        let mut events = run(&mut s, &press(0, true, false), 2);
        events.extend(run(&mut s, &STILL, 10));
        assert!(has(&events, EventKind::Tag), "missed at {d},{z}");
    }
}

#[test]
fn a_full_charge_goes_through_everyone() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(0.5, 0.0));
    let mut events = run(&mut s, &press(0, true, false), 65);
    assert!(has(&events, EventKind::ChargeFull));
    for (i, x) in [(8, 2.6), (9, 3.7), (10, 4.8)] {
        put(&mut s, i, v2(x, 0.2));
    }
    events = run(&mut s, &STILL, 60);
    assert!(events.iter().filter(|e| e.kind == EventKind::Tag).count() >= 3);
}

#[test]
fn only_a_late_dodge_is_a_phantom() {
    for (wait, expect) in [(2, false), (19, true)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        wind_up(&mut s, 9, v2(4.3, 0.0));
        run(&mut s, &STILL, wait);
        let mut events = run(&mut s, &press(0, false, true), 1);
        assert_eq!(has(&events, EventKind::Phantom), expect, "after {wait} ticks");
        events = run(&mut s, &STILL, 30);
        assert_eq!(has(&events, EventKind::Grab), !expect, "a dodge wasted early is punished");
        assert_eq!(s.flow < 0.3 && s.pace > 0.7, expect);
    }
}

#[test]
fn bodies_stay_apart_and_numbers_stay_sane() {
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            let mut out = [0.0; VIEW_LEN];
            view::write(&s, &mut out);
            assert!(out.iter().all(|x| x.is_finite()));
            assert!((0.0..=1.0).contains(&s.danger));
            for i in 7..14 {
                let p = &s.p[i];
                assert!(p.pos.len() < 12.0);
                if s.phase == Phase::Raid && p.solid() && s.r().act == Act::Move && s.r().y == 0.0 {
                    let gap = (p.pos - s.r().pos).len();
                    assert!(gap > 0.5, "seed {seed} tick {}: {gap}", s.tick);
                }
            }
        }
    }
}

#[test]
fn danger_never_jumps() {
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        let mut last = 0.0;
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            assert!((s.danger - last).abs() < 0.16);
            last = s.danger;
        }
    }
}

#[test]
fn same_seed_same_match_and_snapshots_resume_exactly() {
    for seed in 0..6 {
        let (mut a, mut b) = (Sim::new(config(seed, Mode::Match, 7)), Sim::new(config(seed, Mode::Match, 7)));
        let mut other = Sim::new(config(seed + 100, Mode::Match, 7));
        for t in 0..3000 {
            a.step(&ROBOTS);
            b.step(&ROBOTS);
            if t % 177 == 0 {
                let mut buf = [0; SNAPSHOT_MAX];
                let n = b.snapshot(&mut buf);
                assert!(n > 0);
                assert!(other.restore(&buf[..n]));
                std::mem::swap(&mut b, &mut other);
            }
            assert_eq!(a.hash(), b.hash());
        }
        assert_ne!(a.hash(), other.hash());
    }
}

#[test]
fn damaged_snapshots_are_refused() {
    let mut s = Sim::new(config(1, Mode::Match, 7));
    let mut buf = [0; SNAPSHOT_MAX];
    let n = s.snapshot(&mut buf);
    buf[200] ^= 4;
    assert!(!s.restore(&buf[..n]));
    assert!(!s.restore(&buf[..n - 1]));
    assert!(!s.restore(&[]));
}

#[test]
fn matches_finish_with_both_sides_scoring() {
    let mut s = Sim::new(config(3, Mode::Match, 7));
    let mut ticks = 0;
    while s.phase != Phase::Over {
        s.step(&ROBOTS);
        ticks += 1;
        assert!(ticks < 60 * 60 * 20);
    }
    assert_eq!(s.raid_no, T.raids);
    assert!(s.score[0] > 5 && s.score[1] > 5);
}

#[test]
fn typescript_names_and_offsets_are_current() {
    let mut now = String::new();
    super_sim::abi::typescript(&mut now).unwrap();
    assert_eq!(now, include_str!("../../../src/sim/abi.ts"), "run super/sim/build.mjs");
}
