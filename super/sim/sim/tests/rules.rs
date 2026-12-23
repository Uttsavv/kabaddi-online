use super_sim::kinds::*;
use super_sim::math::{V2, v2};
use super_sim::tune::T;
use super_sim::view::{self, VIEW_LEN};
use super_sim::world::*;
use super_sim::{Config, Input};

const STILL: [Option<Input>; PLAYERS] = [Some(Input { stick: V2::ZERO, touch: false, dodge: false, burst: false, awaken: false }); PLAYERS];
const ROBOTS: [Option<Input>; PLAYERS] = [None; PLAYERS];

/// The first `men` slots to stay on as a team thins out.
fn mat(men: usize) -> u8 {
    [0usize, 6, 3, 1, 5, 2, 4][..men].iter().fold(0, |m, s| m | 1 << s)
}

fn config(seed: u32, mode: Mode, men: usize) -> Config {
    Config { seed, difficulty: Difficulty::Normal, skill: Skill::Expert, mode, mat: [0x7f, mat(men)], captain: [1, 0], ..Config::default() }
}

/// A raid under way where nobody moves unless told to.
fn quiet(mode: Mode, defenders: usize) -> Sim {
    let mut s = Sim::new(config(1, mode, defenders));
    while s.phase == Phase::Intro {
        s.step(&STILL);
    }
    s
}

fn put(s: &mut Sim, who: usize, at: V2) {
    s.w.p[who].pos = at;
    s.w.p[who].vel = V2::ZERO;
    s.w.p[who].yaw = if who < 7 { 0.0 } else { std::f32::consts::PI };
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

/// Marks `n` defenders touched.
fn touch(s: &mut Sim, n: usize) {
    for i in 7..7 + n {
        s.w.p[i].touched = true;
        s.w.p[i].spent = true;
    }
    s.w.tags = n as u8;
    s.w.lobbies = n > 0;
}

fn go_home(s: &mut Sim) -> Event {
    put(s, 0, v2(0.0, 0.0));
    let events = run(s, &STILL, 1);
    *events.iter().find(|e| e.kind == EventKind::RaidEnd).expect("the raid ends at the midline")
}

fn press(who: usize, touch: bool, dodge: bool) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[who] = Some(Input { touch, dodge, ..Input::default() });
    inputs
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
fn breath_runs_out() {
    let mut s = quiet(Mode::Raid, 7);
    let events = run(&mut s, &STILL, (T.breath * 60.0) as usize + 5);
    assert!(events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Breathless));
    assert_eq!(s.score, [0, 1]);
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

/// Holds one player's stick and buttons.
fn hold(who: usize, stick: V2) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[who] = Some(Input { stick, ..Input::default() });
    inputs
}

#[test]
fn a_short_match_is_as_long_as_asked() {
    let mut s = Sim::new(Config { raids: 6, ..config(5, Mode::Match, 7) });
    let mut sides = vec![s.raiding];
    while s.phase != Phase::Over {
        s.step(&ROBOTS);
        if s.raid_no as usize > sides.len() {
            sides.push(s.raiding);
        }
    }
    assert_eq!(sides, [0, 1, 0, 1, 0, 1]);
}

#[test]
fn bonus_needs_six_defenders_and_no_touch() {
    for (defenders, touched, expect) in [(7, 0, true), (6, 0, true), (5, 0, false), (7, 1, false)] {
        let mut s = quiet(Mode::Raid, defenders);
        cross(&mut s);
        touch(&mut s, touched);
        put(&mut s, 0, v2(6.0, 1.9));
        run(&mut s, &STILL, 5);
        assert!(!s.bonus, "a toe over the line is not enough");
        run(&mut s, &STILL, (T.bonus_hold * 60.0) as usize);
        assert_eq!(s.bonus, expect, "{defenders} defenders, {touched} touched");
    }
}

#[test]
fn home_without_the_baulk_line_or_a_touch_is_out() {
    for (depth, expect) in [(4.2, Outcome::Out), (4.5, Outcome::Empty)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(depth, 2.2));
        s.step(&STILL);
        assert_eq!(go_home(&mut s).outcome, expect, "from {depth}");
    }
}

#[test]
fn a_first_step_back_only_starts_again() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(-0.5, 0.0));
    s.step(&STILL);
    assert_eq!(s.phase, Phase::Raid);
    assert!(!s.crossed);
}

#[test]
fn two_empty_raids_make_the_next_do_or_die() {
    let mut s = Sim::new(Config { empties: 2, ..config(1, Mode::Raid, 7) });
    while s.phase == Phase::Intro {
        s.step(&STILL);
    }
    assert!(s.do_or_die);
    cross(&mut s);
    put(&mut s, 0, v2(5.0, 2.2));
    s.step(&STILL);
    assert_eq!(go_home(&mut s).outcome, Outcome::Out);
    assert_eq!(s.score, [0, 1]);
}

#[test]
fn the_mat_the_raider_and_the_side_are_as_asked() {
    let mut s = Sim::new(Config { mat: [0b0110110, 0b1111011], side: 1, raider_slot: 4, ..config(1, Mode::Raid, 7) });
    assert_eq!((s.raiding, s.raider), (1, 11));
    assert!(!s.p[0].on_mat && s.p[1].on_mat && !s.p[3].on_mat && !s.p[9].on_mat);
    assert_eq!((s.active(), s.mat(0), s.mat(1)), (4, 0b0110110, 0b1111011));
    assert!(!s.super_on() && !s.bonus_open);
    let roles: Vec<Role> = [1, 2, 4, 5].map(|i| s.p[i].role).to_vec();
    assert_eq!(roles, [Role::CornerL, Role::CoverL, Role::CoverR, Role::CornerR]);
    while s.phase != Phase::Over {
        s.step(&ROBOTS);
    }
}

#[test]
fn lobbies_are_out_until_a_touch() {
    let out = |touched: usize, z: f32| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        touch(&mut s, touched);
        put(&mut s, 0, v2(1.0, z));
        s.w.p[0].lean = 1.0;
        s.step(&hold(0, v2(0.0, 1.0)));
        s.phase == Phase::Result && s.outcome == Outcome::Out
    };
    assert!(out(0, 5.05) && !out(1, 5.05) && out(1, 6.25));
}

#[test]
fn only_a_long_push_steps_out() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 4.6));
    let push = hold(0, v2(0.0, 1.0));
    run(&mut s, &push, 30);
    assert_eq!(s.phase, Phase::Raid);
    run(&mut s, &push, 60);
    assert_eq!(s.outcome, Outcome::Out);
}

#[test]
fn no_dodge_carries_him_over_a_line() {
    for (from, way) in [(v2(2.0, 3.8), v2(0.3, 1.0)), (v2(2.0, -3.8), v2(0.0, -1.0)), (v2(7.2, 0.0), v2(1.0, 0.0)), (v2(7.0, 3.6), v2(0.7, 0.7))] {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 0, from);
        put(&mut s, 7, v2(3.0, -3.4 * way.z.signum()));
        for t in 0..70 {
            let mut inputs = hold(0, if t < 25 { way } else { V2::ZERO });
            inputs[0].as_mut().unwrap().dodge = t < 25 && t % 20 < 3;
            s.step(&inputs);
            assert_eq!(s.phase, Phase::Raid, "from {from:?} toward {way:?}, tick {t}");
        }
    }
}

#[test]
fn his_chest_follows_the_stick_and_turns_right_round_when_it_is_held_home() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    run(&mut s, &hold(0, v2(0.0, 1.0)), 30);
    assert!((0.7..1.6).contains(&s.r().yaw) && !s.r().running, "{}", s.r().yaw);
    let sideways = s.r().vel.len();
    assert!((2.7..3.3).contains(&sideways), "{sideways}");
    run(&mut s, &hold(0, v2(-1.0, 0.0)), 5);
    assert!(s.r().yaw.abs() < 2.0 && s.r().vel.x < -1.0, "a short pull is a step back");
    run(&mut s, &hold(0, v2(-1.0, 0.0)), 25);
    assert!(s.r().yaw.abs() > 2.5 && s.r().vel.x < -4.8);
}

#[test]
fn he_answers_the_stick_at_once_and_stops_dead() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    run(&mut s, &hold(0, v2(0.0, 1.0)), 7);
    assert!(s.r().vel.z > 2.1);
    run(&mut s, &STILL, 6);
    assert!(s.r().vel.len() < 0.05);
}

#[test]
fn one_button_touches_in_reach_and_feints_out_of_it() {
    for (gap, expect) in [(1.5, EventKind::Tag), (2.4, EventKind::Feint)] {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 0, v2(4.0, 0.0));
        put(&mut s, 7, v2(4.0 + gap, 0.0));
        assert_eq!(s.mark_now() >= 0, gap < 2.0);
        let mut events = run(&mut s, &press(0, true, false), 2);
        events.extend(run(&mut s, &STILL, 14));
        assert!(has(&events, expect), "{gap} m");
        assert_eq!(s.p[7].act == Act::Touched && s.p[7].spent, gap < 2.0);
    }
}

#[test]
fn a_man_who_falls_for_a_feint_cannot_slip_the_next_touch() {
    let (mut fell, mut touched) = (0, 0);
    for seed in 0..120 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        put(&mut s, 0, v2(4.7, 0.0));
        s.w.time = 16.0;
        run(&mut s, &inputs, 30);
        inputs[0] = Some(Input { touch: true, ..Input::default() });
        run(&mut s, &inputs, 3);
        inputs[0] = Some(Input::default());
        run(&mut s, &inputs, 32);
        let Some(i) = (7..14).find(|&i| s.p[i].act == Act::Stagger) else {
            continue;
        };
        fell += 1;
        for t in 0..20 {
            let to = s.p[i].pos - s.r().pos;
            inputs[0] = Some(Input { stick: to.norm_or(V2::ZERO), touch: t > 4 && t < 8, ..Input::default() });
            s.step(&inputs);
        }
        touched += s.p[i].touched as u32;
    }
    assert!(fell > 15 && touched * 10 >= fell * 8, "{touched} of {fell}");
}

#[test]
fn the_game_picks_the_dodge_and_a_late_one_is_a_clean_beat() {
    for (kind, act, note) in
        [(TackleKind::Ankle, Act::Leap, EventKind::LeapOver), (TackleKind::Thigh, Act::Dodge, EventKind::Dodge), (TackleKind::Block, Act::Slide, EventKind::Dubki)]
    {
        for (wait, perfect) in [(4, false), (27, true)] {
            let mut s = quiet(Mode::Raid, 7);
            cross(&mut s);
            put(&mut s, 0, v2(4.0, 0.0));
            put(&mut s, 7, v2(5.4, 0.5));
            put(&mut s, 8, v2(5.4, -0.6));
            for i in [7, 8] {
                let p = &mut s.w.p[i];
                p.tackle = kind;
                p.target = 0;
                p.start(Act::Windup, 0.5, 0.0);
                p.brain.job = Job::Go;
                p.brain.kind = kind;
            }
            if kind != TackleKind::Block {
                put(&mut s, 8, v2(7.0, 4.0));
                s.w.p[8].go(Act::Move);
            }
            run(&mut s, &STILL, wait);
            let mut inputs = hold(0, v2(0.0, 1.0));
            inputs[0].as_mut().unwrap().dodge = true;
            let mut events = run(&mut s, &inputs, 1);
            assert_eq!(s.r().act, act, "{kind:?}");
            events.extend(run(&mut s, &hold(0, v2(0.0, 1.0)), 24));
            assert!(has(&events, note));
            assert_eq!(has(&events, EventKind::Perfect), perfect, "{kind:?} after {wait}");
            assert!(!perfect || !has(&events, EventKind::Grab), "{kind:?} after {wait}");
        }
    }
}

#[test]
fn a_press_during_a_hit_stop_is_not_lost() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 0.0));
    s.w.stop = 14;
    let mut events = run(&mut s, &press(0, false, true), 2);
    events.extend(run(&mut s, &STILL, 14));
    assert!(has(&events, EventKind::Dodge));
}

#[test]
fn a_super_tackle_needs_three_or_fewer() {
    for (defenders, points) in [(3, 2), (4, 1)] {
        let mut s = quiet(Mode::Raid, defenders);
        cross(&mut s);
        put(&mut s, 0, v2(5.0, 1.8));
        put(&mut s, 7, v2(6.2, 1.8));
        let mut events = run(&mut s, &press(7, true, false), 2);
        events.extend(run(&mut s, &STILL, 600));
        assert!(has(&events, EventKind::Grab));
        let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
        assert_eq!((end.outcome, end.count, end.super_tackle), (Outcome::Caught, points, points == 2));
    }
}

#[test]
fn a_hand_over_the_line_scores_and_puts_the_holder_out() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(1.4, 0.0));
    put(&mut s, 9, v2(2.5, 0.0));
    let mut events = run(&mut s, &press(9, true, false), 2);
    events.extend(run(&mut s, &STILL, 24));
    assert!(has(&events, EventKind::Grab));
    let mut home = hold(0, v2(-1.0, 0.0));
    for t in 0..120 {
        home[0].as_mut().unwrap().touch = t % 17 < 4;
        events.extend(run(&mut s, &home, 1));
    }
    let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
    assert_eq!((end.outcome, end.count, s.out_count[1]), (Outcome::Escape, 1, 1));
}

#[test]
fn a_dash_near_the_line_shoves_him_out() {
    for (z, expect) in [(5.5, true), (3.8, false)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        touch(&mut s, 1);
        put(&mut s, 0, v2(4.0, z));
        put(&mut s, 9, v2(4.0, z - 1.5));
        s.w.p[9].tackle = TackleKind::Dash;
        s.w.p[9].start(Act::Windup, 0.1, 0.0);
        let events = run(&mut s, &STILL, 60);
        assert!(has(&events, EventKind::Grab));
        assert_eq!(s.phase == Phase::Result, expect, "at z {z}");
    }
}

#[test]
fn a_person_defends_with_the_same_two_buttons() {
    for (gap, touch, stick, grab, told) in [(1.6, true, 0.0, true, true), (3.4, true, 0.0, false, true), (1.6, false, 0.0, false, false), (1.6, false, 1.0, false, false)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(4.0, 0.0));
        put(&mut s, 9, v2(4.0 + gap, 0.0));
        let mut inputs = press(9, touch, !touch);
        inputs[9].as_mut().unwrap().stick = v2(0.0, stick);
        let mut events = run(&mut s, &inputs, 2);
        assert!(told || s.p[9].act == Act::Dodge);
        events.extend(run(&mut s, &STILL, 40));
        assert_eq!((has(&events, EventKind::Grab), has(&events, EventKind::Telegraph)), (grab, told), "{gap} {touch}");
    }
}

#[test]
fn the_seat_moves_on_only_when_its_man_is_done() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 1.0));
    put(&mut s, 12, v2(3.5, 2.4));
    assert_eq!(s.best_placed(1, 8), 8);
    s.w.p[8].spent = true;
    assert_eq!(s.best_placed(1, 8), 12);
    assert_eq!(s.best_placed(0, 3), 0);
}

#[test]
fn the_shape_keeps_its_width_and_its_chains() {
    let (mut ticks, mut linked) = (0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        let mut inputs = ROBOTS;
        while s.phase != Phase::Result {
            let a = s.tick as f32 / 90.0 + seed as f32;
            let to = v2(3.4 + (a * 0.7).sin() * 0.8, (a * 0.9).sin() * 2.4) - s.r().pos;
            inputs[0] = Some(Input { stick: (to * 2.0).clamp_len(1.0), ..Input::default() });
            s.step(&inputs);
            if s.time > 12.0 {
                break;
            }
            if s.phase != Phase::Raid || s.squad.play != Play::Shape || s.defenders().any(|i| !matches!(s.p[i].act, Act::Move)) {
                continue;
            }
            ticks += 1;
            let z: Vec<f32> = s.defenders().map(|i| s.p[i].pos.z).collect();
            assert!(z[0] - z[6] > 7.0, "seed {seed}: {z:?}");
            assert!(z.windows(2).filter(|w| w[0] < w[1] - 0.4).count() <= 1, "seed {seed}: {z:?}");
            linked += (s.p[7].link == 8) as u32 + (s.p[13].link == 12) as u32;
        }
    }
    assert!(ticks > 5000);
    assert!(linked as f32 > ticks as f32 * 2.0 * 0.9, "{linked} of {ticks}");
}

#[test]
fn every_man_who_is_out_stops_playing() {
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase == Phase::Raid {
                assert!((7..14).filter(|&i| s.p[i].spent).all(|i| s.p[i].act == Act::Touched && s.p[i].link < 0));
            }
        }
    }
}

#[test]
fn a_guided_raid_waits_for_the_player_and_always_ends_well() {
    for dawdle in [0, 300] {
        let mut s = Sim::new(Config { mode: Mode::Lesson, difficulty: Difficulty::Easy, ..config(1, Mode::Lesson, 7) });
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        let mut go = |s: &mut Sim, stick: V2, n: usize| {
            inputs[0] = Some(Input { stick, ..Input::default() });
            run(s, &inputs, n)
        };
        go(&mut s, V2::ZERO, dawdle);
        while !s.baulk {
            go(&mut s, v2(1.0, 0.0), 1);
        }
        s.teach(Lesson::Offer);
        while s.mark_now() < 0 {
            go(&mut s, V2::ZERO, 1);
        }
        go(&mut s, V2::ZERO, dawdle);
        let mut events = run(&mut s, &press(0, true, false).map(|i| i.filter(|i| i.touch)), 2);
        events.extend(go(&mut s, V2::ZERO, 20));
        assert!(has(&events, EventKind::Tag));
        s.teach(Lesson::Tackle);
        while !s.defenders().any(|i| s.p[i].act == Act::Windup && s.p[i].act_t > 0.5) {
            go(&mut s, V2::ZERO, 1);
        }
        assert!(!has(&go(&mut s, V2::ZERO, dawdle), EventKind::Grab));
        let mut events = run(&mut s, &press(0, false, true).map(|i| i.filter(|i| i.dodge)), 2);
        events.extend(go(&mut s, V2::ZERO, 60));
        assert!(has(&events, EventKind::Perfect) && has(&events, EventKind::TackleMiss) && !has(&events, EventKind::Grab));
        assert_eq!(s.breath, T.breath);
        s.teach(Lesson::Home);
        let events = go(&mut s, v2(-1.0, 0.0), 200);
        assert!(events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Escape && e.count == 1));
    }
}

#[test]
fn hammering_every_button_cannot_strand_the_guided_raid() {
    let mut s = Sim::new(Config { mode: Mode::Lesson, difficulty: Difficulty::Easy, ..config(3, Mode::Lesson, 7) });
    let mut stage = Lesson::Wait;
    for n in 0..60 * 60 {
        let next = if s.tags > 0 {
            Lesson::Tackle
        } else if s.baulk {
            Lesson::Offer
        } else {
            Lesson::Wait
        };
        if stage != Lesson::Home && next != stage {
            stage = next;
            s.teach(stage);
        }
        let mut inputs = ROBOTS;
        let stick = if stage == Lesson::Home { v2(-1.0, 0.0) } else { V2::from_yaw(n as f32 * 0.013) + v2(0.35, 0.0) };
        inputs[0] = Some(Input { stick, touch: n % 14 < 3, dodge: n % 90 < 3, ..Input::default() });
        let events = run(&mut s, &inputs, 1);
        if has(&events, EventKind::Perfect) && stage == Lesson::Tackle {
            stage = Lesson::Home;
            s.teach(stage);
        }
        if let Some(end) = events.iter().find(|e| e.kind == EventKind::RaidEnd) {
            assert_eq!((end.outcome, end.count), (Outcome::Escape, 1));
            return;
        }
    }
    panic!("stuck at {stage:?}, {} on the mat", s.defenders().filter(|&i| s.p[i].active()).count());
}

#[test]
fn typescript_names_and_offsets_are_current() {
    let mut now = String::new();
    super_sim::abi::typescript(&mut now).unwrap();
    assert_eq!(now, include_str!("../../../src/sim/abi.ts"), "run super/sim/build.mjs");
}

fn on_the_clock(seed: u32, half: u16) -> Sim {
    Sim::new(Config { half, side: (seed % 2) as u8, ..config(seed, Mode::Match, 7) })
}

#[test]
fn two_halves_on_the_clock_with_the_ends_and_the_first_raid_changing() {
    for seed in 0..8 {
        let mut s = on_the_clock(seed, 45);
        let (mut last, mut clock, mut starts) = ((1, seed % 2, false), 45.0, vec![]);
        while s.phase != Phase::Over {
            let phase = s.phase;
            s.step(&ROBOTS);
            assert!(phase == Phase::Raid || s.clock == clock || s.half_no as u32 != last.0, "the clock ran in {phase:?}");
            clock = s.clock;
            let now = (s.half_no as u32, s.raiding as u32, s.turned);
            if now.0 != last.0 || starts.is_empty() {
                starts.push((s.raiding as u32, s.mirrored()));
            }
            last = now;
        }
        let first = seed % 2;
        assert_eq!(starts, [(first, first == 1), (1 - first, first == 1)], "the side at the right-hand end raids first in both halves");
        assert!(s.half_no == 2 && s.clock == 0.0);
        assert!(s.score[0] != s.score[1] || s.extra == T.extra);
        assert!(s.extra.is_multiple_of(2), "each side gets the same number of extra raids");
    }
}

#[test]
fn a_raid_under_way_is_played_out_when_the_time_is_up() {
    let mut s = on_the_clock(0, 45);
    while s.phase != Phase::Raid {
        s.step(&ROBOTS);
    }
    s.w.clock = 0.5;
    run(&mut s, &STILL, 120);
    assert_eq!((s.phase, s.clock), (Phase::Raid, 0.0));
}

#[test]
fn a_level_match_goes_to_pairs_of_extra_raids() {
    for (lead, more) in [(0, true), (1, false)] {
        let mut s = on_the_clock(0, 45);
        s.w.half_no = 2;
        s.w.clock = 0.0;
        s.w.score = [9 + lead, 9];
        s.w.phase = Phase::Result;
        s.w.raid_no = 20;
        while s.phase == Phase::Result {
            s.step(&ROBOTS);
        }
        assert_eq!((s.phase == Phase::Intro, s.extra), (more, more as u8));
    }
}

#[test]
fn half_time_waits_for_a_press_but_not_for_ever() {
    for pressed in [true, false] {
        let mut s = on_the_clock(0, 45);
        s.w.clock = 0.0;
        s.w.phase = Phase::Result;
        while !s.interval {
            s.step(&ROBOTS);
        }
        let mut waited = 0;
        while s.interval {
            s.step(&if pressed && waited > 60 { press(3, waited % 2 == 0, false) } else { STILL });
            waited += 1;
        }
        assert_eq!(waited < 80, pressed);
        assert!(waited as f32 <= T.half_time * 60.0 + 2.0 && s.half_no == 2);
    }
}

#[test]
fn the_chosen_raider_goes_and_the_best_one_left_stands_in() {
    let start = |out: usize| {
        let mut s = Sim::new(Config { captain: [4, 0], ..config(1, Mode::Match, 7) });
        s.w.outs[0][0] = out as i8;
        s.w.out_count[0] = 1;
        s.w.raiding = 1;
        s.w.phase = Phase::Result;
        while s.phase == Phase::Result {
            s.step(&ROBOTS);
        }
        s.raider
    };
    assert_eq!((start(5), start(3)), (3, 1));
}

#[test]
fn a_match_resumes_from_a_snapshot_at_any_point() {
    let (mut a, mut b, mut spare) = (on_the_clock(4, 45), on_the_clock(4, 45), on_the_clock(9, 60));
    let mut buf = [0; SNAPSHOT_MAX];
    while a.phase != Phase::Over {
        a.step(&ROBOTS);
        b.step(&ROBOTS);
        if a.tick.is_multiple_of(97) {
            let n = b.snapshot(&mut buf);
            assert!(spare.restore(&buf[..n]));
            std::mem::swap(&mut b, &mut spare);
        }
        assert_eq!(a.hash(), b.hash());
    }
}

#[test]
fn a_tackle_from_a_good_place_shows_better_odds_than_a_hopeless_one() {
    let odds = |gap: f32, turned: bool, depth: f32| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(depth, 0.0));
        s.w.time = 8.0;
        s.w.p[0].yaw = if turned { std::f32::consts::PI } else { 0.0 };
        put(&mut s, 9, v2(depth + gap, 0.0));
        s.hold_odds(9)
    };
    assert!(odds(1.4, true, 6.0) > 0.6 && odds(1.4, true, 5.0) > odds(1.4, false, 5.0) + 0.2);
    assert!(odds(1.4, false, 2.0) < 0.3 && odds(3.6, true, 5.0) < 0.3);
}

#[test]
fn defenders_roll_into_a_run_and_never_twitch() {
    let (mut walked, mut twitches) = (0, 0);
    for seed in 1..=12 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        let mut last = [None::<(V2, V2)>; PLAYERS];
        while s.phase != Phase::Over && s.tick < 2400 {
            s.step(&ROBOTS);
            for (i, was) in last.iter_mut().enumerate().skip(7) {
                let p = &s.w.p[i];
                if p.act != Act::Move || s.phase != Phase::Raid {
                    *was = None;
                    continue;
                }
                let push = was.map_or(V2::ZERO, |(vel, _)| p.vel - vel);
                if let Some((_, before)) = *was {
                    walked += 1;
                    twitches += (push.len() > 0.05 && before.len() > 0.05 && push.dot(before) < 0.0) as u32;
                }
                *was = Some((p.vel, push));
            }
        }
    }
    assert!(walked > 20_000 && twitches * 50 < walked, "{twitches} of {walked}");
}

#[test]
fn a_dodge_in_the_last_moment_is_free_and_an_idle_one_is_not() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    let mut press = STILL;
    press[0] = Some(Input { dodge: true, ..Input::default() });
    let full = s.r().stamina;
    s.step(&press);
    assert!(full - s.r().stamina > T.dodge_stamina * 0.9);
    let mut free = 0;
    for seed in 1..=40 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        while s.phase != Phase::Over && s.tick < 2400 {
            let before = s.r().stamina;
            s.step(&ROBOTS);
            if s.events[..s.event_count].iter().any(|e| e.kind == EventKind::Perfect) {
                assert!(s.r().stamina >= before - 0.01);
                free += 1;
            }
        }
    }
    assert!(free > 0);
}

fn dash(way: V2) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[0] = Some(Input { stick: way, burst: true, ..Input::default() });
    inputs
}

#[test]
fn a_dash_covers_ground_burns_breath_and_leaves_him_open() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 7, v2(7.0, -4.0));
    put(&mut s, 0, v2(1.5, 0.0));
    let (from, breath) = (s.p[0].pos, s.breath);
    s.step(&dash(v2(1.0, 0.0)));
    run(&mut s, &hold(0, v2(1.0, 0.0)), 17);
    assert!(s.p[0].pos.x - from.x > 2.3, "{}", s.p[0].pos.x);
    assert!(breath - s.breath > T.burst_breath);
    assert!(s.p[0].open_t > 0.0);
    let events = run(&mut s, &press(0, true, true), 10);
    assert!(!has(&events, EventKind::Dodge) && !has(&events, EventKind::Feint), "nothing comes out of him while he is off balance");
}

#[test]
fn only_a_dodge_at_the_end_of_a_dash_is_safe_once_he_is_tired() {
    let safe = |wait: usize| {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 7, v2(7.0, -4.0));
        put(&mut s, 0, v2(1.5, 0.0));
        s.w.p[0].stamina = 0.22;
        s.step(&dash(v2(1.0, 0.0)));
        run(&mut s, &hold(0, v2(1.0, 0.0)), wait);
        let events = run(&mut s, &press(0, false, true), 1);
        assert!(has(&events, EventKind::Dodge));
        s.p[0].safe_t > 0.0
    };
    assert!(!safe(3) && safe(12));
}

#[test]
fn a_touch_out_of_a_dash_reaches_farther() {
    let lands = |burst: bool| {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 0, v2(2.5, 0.0));
        put(&mut s, 7, v2(2.5 + T.touch_range + 0.3, 0.0));
        let mut go = hold(0, v2(1.0, 0.0));
        go[0] = go[0].map(|i| Input { burst, touch: false, ..i });
        s.step(&go);
        go[0] = go[0].map(|i| Input { touch: true, ..i });
        has(&run(&mut s, &go, 20), EventKind::Tag)
    };
    assert!(lands(true) && !lands(false));
}

#[test]
fn awakening_is_earned_burns_breath_twice_as_fast_and_wears_him_out() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 7, v2(7.0, -4.0));
    let mut wake = STILL;
    wake[0] = Some(Input { awaken: true, ..Input::default() });
    s.step(&wake);
    assert!(!s.p.iter().any(|_| s.awake_t > 0.0), "not before it is full");
    s.step(&STILL);
    s.w.fire[0] = 1.0;
    s.step(&wake);
    assert!(s.awake_t > 0.0 && s.fire[0] == 0.0);
    let breath = s.breath;
    run(&mut s, &STILL, 60);
    assert!((breath - s.breath - T.awake_breath).abs() < 0.1);
    run(&mut s, &STILL, 250);
    assert!(s.weary_t > 0.0 && s.p[0].stamina == 0.0);
    assert!(!has(&run(&mut s, &dash(v2(1.0, 0.0)), 1), EventKind::Burst), "too worn out to dash");
    run(&mut s, &STILL, 200);
    assert!(s.awake == NOBODY && s.p[0].stamina > 0.0);
}

#[test]
fn a_person_who_pushes_over_a_line_in_defence_is_out() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 7, v2(4.0, 4.6));
    let push = hold(7, v2(0.0, 1.0));
    assert!(!has(&run(&mut s, &push, 30), EventKind::Stray));
    assert!(has(&run(&mut s, &push, 60), EventKind::Stray));
    assert!(s.p[7].spent && s.stake() == 1);
}
