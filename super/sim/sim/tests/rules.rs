use super_sim::kinds::*;
use super_sim::math::{V2, v2, wrap};
use super_sim::tune::{T, TICK};
use super_sim::view::{self, VIEW_LEN};
use super_sim::world::*;
use super_sim::{Config, Input};

const STILL: [Option<Input>; PLAYERS] = [Some(Input { stick: V2::ZERO, attack: false, evade: false, awaken: false }); PLAYERS];
const ROBOTS: [Option<Input>; PLAYERS] = [None; PLAYERS];

fn config(seed: u32, mode: Mode, defenders: u8) -> Config {
    Config { seed, difficulty: Difficulty::Normal, skill: Skill::Expert, mode, defenders, raider_slot: 0, raids: 0, powers: true }
}

/// A raid under way where nobody moves unless told to.
fn quiet(mode: Mode, defenders: u8) -> Sim {
    let mut s = Sim::new(config(1, mode, defenders));
    while s.phase == Phase::Intro {
        s.step(&STILL);
    }
    s
}

/// The same hands, but this man plays himself.
fn robot(who: usize, mut inputs: [Option<Input>; PLAYERS]) -> [Option<Input>; PLAYERS] {
    inputs[who] = None;
    inputs
}

fn put(s: &mut Sim, who: usize, at: V2) {
    s.w.p[who].pos = at;
    s.w.p[who].vel = V2::ZERO;
    s.w.p[who].brain.spot = at;
    s.w.p[who].brain.stick = V2::ZERO;
    if s.w.p[who].raider {
        for g in &mut s.w.seen {
            *g = Glimpse { pos: at, ..*g };
            g.vel = V2::ZERO;
        }
    }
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
        put(&mut s, 0, v2(T.court.bonus + 0.25, 1.9));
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
    put(&mut s, 0, v2(T.court.baulk + 0.25, 2.2));
    s.step(&STILL);
    assert_eq!(go_home(&mut s).outcome, Outcome::Empty);
    assert_eq!(s.score, [0, 0]);

    let mut s = quiet(Mode::Match, 7);
    s.w.do_or_die = true;
    cross(&mut s);
    put(&mut s, 0, v2(T.court.baulk + 0.25, 2.2));
    s.step(&STILL);
    assert_eq!(go_home(&mut s).outcome, Outcome::Out);
    assert_eq!(s.score, [0, 1]);
}

#[test]
fn lobbies_open_on_contact() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(1.0, T.court.half_width - T.court.lobby + 0.4));
    s.w.p[0].lean = 1.0;
    s.step(&hold(0, v2(0.0, 1.0), false));
    assert_eq!((s.phase, s.outcome), (Phase::Result, Outcome::Out));

    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    touch(&mut s, 1);
    put(&mut s, 0, v2(1.0, T.court.half_width - T.court.lobby + 0.4));
    s.step(&STILL);
    assert_eq!(s.phase, Phase::Raid);
    put(&mut s, 0, v2(1.0, T.court.half_width + 0.1));
    s.w.p[0].lean = 1.0;
    s.step(&hold(0, v2(0.0, 1.0), false));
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
fn leaning_into_a_man_is_a_touch_even_at_a_walk() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 0.0));
    put(&mut s, 7, v2(2.9, 0.0));
    s.w.p[7].yaw = 0.0;
    s.w.p[7].brain.nerve = 0.0;
    run(&mut s, &hold(0, v2(0.45, 0.0), false), 40);
    assert!(s.p[7].touched);
}

#[test]
fn a_defender_pulls_up_at_every_line() {
    for (at, dir) in [(v2(3.0, 3.8), v2(0.0, 1.0)), (v2(3.0, -3.8), v2(0.0, -1.0)), (v2(6.2, 0.0), v2(1.0, 0.0)), (v2(0.5, 0.0), v2(-1.0, 0.0))] {
        let mut s = quiet(Mode::Match, 7);
        cross(&mut s);
        put(&mut s, 9, at);
        s.w.p[9].start(Act::Tackle, 0.4, 0.0);
        s.w.p[9].dir = dir;
        s.w.p[9].vel = dir * 9.0;
        for _ in 0..150 {
            s.step(&STILL);
            let p = s.p[9].pos;
            assert!(p.z.abs() < s.side_line() && p.x > 0.0 && p.x < T.court.half_length, "{p:?}");
        }
        assert_eq!(s.p[9].act, Act::Move);
    }
}

#[test]
fn breath_runs_out() {
    let mut s = quiet(Mode::Raid, 7);
    let events = run(&mut s, &STILL, ((T.count_from + T.breath) * 60.0) as usize + 5);
    assert!(events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Breathless));
    assert_eq!(s.score, [0, 1]);
}

#[test]
fn breath_waits_for_him_to_cross() {
    let mut s = quiet(Mode::Raid, 7);
    run(&mut s, &STILL, 120);
    assert_eq!(s.breath, T.breath);
    cross(&mut s);
    run(&mut s, &STILL, 60);
    assert!((T.breath - s.breath - 1.0).abs() < 0.1, "{} left", s.breath);
}

#[test]
fn a_super_tackle_needs_three_or_fewer() {
    for (defenders, points) in [(3, 2), (4, 1)] {
        let mut s = quiet(Mode::Raid, defenders);
        cross(&mut s);
        let who = (7..14).find(|&i| s.p[i].on_mat).unwrap();
        put(&mut s, 0, v2(3.2, 1.8));
        wind_up(&mut s, who, v2(4.3, 1.8));
        let events = run(&mut s, &robot(who, STILL), 400);
        assert!(has(&events, EventKind::Grab));
        let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
        assert_eq!((end.outcome, end.count, end.super_tackle), (Outcome::Caught, points, points == 2));
    }
}

#[test]
fn reaching_the_line_while_held_scores() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(0.8, 0.0));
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
fn a_grip_cannot_put_a_held_man_out_over_a_line() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.2, 0.0));
    assert!(has(&run(&mut s, &STILL, 40), EventKind::Grab));
    s.w.p[9].tackle = TackleKind::Waist;
    put(&mut s, 0, v2(T.court.half_length - 0.2, 0.0));
    let mut away = STILL;
    away[0] = Some(Input { stick: v2(1.0, 0.0), ..Input::default() });
    let events = run(&mut s, &robot(9, away), 400);
    let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).unwrap();
    assert_ne!(end.outcome, Outcome::Out);
}

#[test]
fn a_tap_touches_within_a_fifth_of_a_second() {
    for (d, z) in [(1.0, 0.0), (1.6, 0.5), (2.1, 0.0), (0.9, 1.4)] {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        let who = (7..14).find(|&i| s.p[i].on_mat).unwrap();
        put(&mut s, 0, v2(2.0, 0.0));
        put(&mut s, who, v2(2.0 + d, z));
        s.w.tags = 1;
        s.w.stood = true;
        let mut events = run(&mut s, &press(0, true, false), 2);
        events.extend(run(&mut s, &STILL, 10));
        assert!(has(&events, EventKind::Tag), "missed at {d},{z}");
    }
}

#[test]
fn the_first_reach_of_a_raid_hangs_but_never_past_a_third_of_a_second() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 0.0));
    put(&mut s, 10, v2(4.1, 0.0));
    let mut events = run(&mut s, &press(0, true, false), 2);
    events.extend(run(&mut s, &STILL, 18));
    assert!(has(&events, EventKind::Tag));
}

#[test]
fn a_catch_plays_at_the_speed_of_everything_else() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.3, 0.0));
    run(&mut s, &STILL, 60);
    let before = (s.p[0].act, s.p[0].act_t, s.p[9].act, s.p[9].act_t);
    assert_eq!((before.0, before.2), (Act::Struggle, Act::Hold));
    run(&mut s, &STILL, 6);
    for (who, act, from) in [(0, before.0, before.1), (9, before.2, before.3)] {
        assert_eq!(s.p[who].act, act);
        assert!((s.p[who].act_t - from - 6.0 * TICK).abs() < 1e-3, "{who} moved {} s in {} s", s.p[who].act_t - from, 6.0 * TICK);
    }
}

#[test]
fn nobody_runs_on_the_spot_against_a_line() {
    let mut s = quiet(Mode::Raid, 7);
    let mut back = STILL;
    back[0] = Some(Input { stick: v2(-1.0, 0.0), ..Input::default() });
    run(&mut s, &back, 200);
    assert!(s.p[0].pos.x < -5.5 && s.p[0].vel.len() < 0.1, "raider at {:?} moving {:?}", s.p[0].pos, s.p[0].vel);
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    let mut deep = STILL;
    deep[9] = Some(Input { stick: v2(1.0, 0.0), ..Input::default() });
    run(&mut s, &deep, 150);
    assert!(s.p[9].pos.x > 5.5 && s.p[9].vel.len() < 0.1, "defender at {:?} moving {:?}", s.p[9].pos, s.p[9].vel);
}

#[test]
fn a_touch_keeps_the_limb_and_the_man_it_began_with() {
    for (gap, stick) in [(1.7, v2(-1.0, 0.0)), (1.8, v2(1.0, 0.0)), (1.2, v2(0.0, -1.0))] {
        let mut s = quiet(Mode::Raid, 2);
        cross(&mut s);
        let men: Vec<usize> = (7..14).filter(|&i| s.p[i].on_mat).collect();
        put(&mut s, 0, v2(2.4, 0.0));
        put(&mut s, men[0], v2(2.4 + gap, 0.3));
        put(&mut s, men[1], v2(2.4, -1.9));
        run(&mut s, &press(0, true, false), 1);
        let meant = (s.p[0].limb, s.p[0].target);
        assert_eq!((s.p[0].act, meant.1), (Act::Strike, men[0] as i8));
        let mut steer = STILL;
        steer[0] = Some(Input { stick, ..Input::default() });
        while s.p[0].act == Act::Strike && s.p[0].hits == 0 {
            assert_eq!((s.p[0].limb, s.p[0].target), meant, "changed at {gap}");
            run(&mut s, &steer, 1);
        }
    }
}

#[test]
fn a_tap_at_nobody_is_a_hand_and_never_a_kick() {
    for before in [Limb::HandL, Limb::HandR, Limb::FootL, Limb::FootR] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        s.w.p[0].limb = before;
        let mut events = run(&mut s, &press(0, true, false), 1);
        events.extend(run(&mut s, &STILL, 12));
        let e = events.iter().find(|e| e.kind == EventKind::Strike).expect("a tap reaches out");
        assert!(e.target == NOBODY && matches!(e.limb, Limb::HandL | Limb::HandR));
    }
}

#[test]
fn a_feint_draws_a_lunge_that_finds_nobody_when_he_steps_off() {
    let (mut bit, mut lunged, mut missed) = (0, 0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Raid, 1));
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        put(&mut s, 0, v2(2.6, 0.0));
        put(&mut s, 10, v2(4.6, 0.0));
        s.w.p[10].yaw = std::f32::consts::PI;
        inputs[0] = Some(Input { attack: true, ..Input::default() });
        let mut events = run(&mut s, &inputs, 20);
        assert!(has(&events, EventKind::Feint) && !has(&events, EventKind::Strike));
        inputs[0] = Some(Input { stick: v2(-0.4, 1.0), ..Input::default() });
        events.extend(run(&mut s, &inputs, 50));
        bit += has(&events, EventKind::Bite) as u32;
        let fooled = |who: i8| events.iter().any(|e| e.kind == EventKind::Bite && e.target == who);
        let lunger = events.iter().find(|e| e.kind == EventKind::Telegraph && fooled(e.actor)).map(|e| e.actor);
        lunged += lunger.is_some() as u32;
        missed += events.iter().any(|e| e.kind == EventKind::TackleMiss && Some(e.actor) == lunger) as u32;
    }
    assert!(bit >= 15 && lunged >= 8 && missed == lunged, "bit {bit}, lunged {lunged}, missed {missed}");
}

#[test]
fn defenders_do_not_change_their_minds_every_moment() {
    let (mut turns, mut ticks) = (0, 0);
    for seed in 0..4 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let mut heading = [None::<f32>; PLAYERS];
        for _ in 0..2400 {
            s.step(&ROBOTS);
            for (i, last) in heading.iter_mut().enumerate() {
                let p = &s.p[i];
                if p.raider || p.side == s.raiding || p.act != Act::Move || !p.on_mat || s.phase != Phase::Raid {
                    *last = None;
                    continue;
                }
                ticks += 1;
                if p.vel.len() > 0.4 {
                    let from = *last.get_or_insert(p.vel.yaw());
                    if wrap(p.vel.yaw() - from).abs() > 1.05 {
                        turns += 1;
                        *last = Some(p.vel.yaw());
                    }
                }
            }
        }
    }
    let rate = 60.0 * turns as f32 / ticks as f32;
    assert!(ticks > 10_000 && rate < 1.6, "{rate:.2} sharp turns a second over {ticks} ticks");
}

#[test]
fn a_blind_sprint_for_the_bonus_line_seldom_gets_home() {
    let home = (0..40)
        .filter(|&seed| {
            let mut s = Sim::new(config(seed, Mode::Raid, 7));
            let mut inputs = ROBOTS;
            let mut back = false;
            let mut events = vec![];
            for _ in 0..600 {
                back |= s.bonus || s.r().pos.x > 5.0;
                inputs[0] = Some(Input { stick: v2(if back { -1.0 } else { 1.0 }, 0.0), ..Input::default() });
                s.step(&inputs);
                events.extend_from_slice(&s.events[..s.event_count]);
            }
            events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Escape)
        })
        .count();
    assert!(home <= 14, "{home} of 40 got home");
}

#[test]
fn the_same_feint_wears_off() {
    let bites = |feints: u8| {
        (0..60)
            .filter(|&seed| {
                let mut s = Sim::new(config(seed, Mode::Raid, 1));
                let mut inputs = ROBOTS;
                inputs[0] = Some(Input::default());
                while s.phase == Phase::Intro {
                    s.step(&inputs);
                }
                put(&mut s, 0, v2(2.6, 0.0));
                put(&mut s, 10, v2(4.6, 0.0));
                s.w.feints = feints;
                inputs[0] = Some(Input { attack: true, ..Input::default() });
                has(&run(&mut s, &inputs, 25), EventKind::Bite)
            })
            .count()
    };
    let (first, fifth) = (bites(0), bites(4));
    assert!(first > fifth * 2, "{first} then {fifth}");
}

#[test]
fn a_touch_neither_moves_nor_stops_the_man_touched() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    put(&mut s, 10, v2(4.5, 0.0));
    let mut events = run(&mut s, &press(0, true, false), 2);
    for _ in 0..60 {
        events.extend(run(&mut s, &STILL, 1));
        assert_eq!(s.p[10].act, Act::Move);
        assert!(s.p[10].vel.len() < 0.6, "{:?}", s.p[10].vel);
    }
    assert!(has(&events, EventKind::Tag) && s.p[10].touched && s.p[10].on_mat);
    assert_eq!((s.phase, s.out_count), (Phase::Raid, [0, 0]));
}

#[test]
fn a_touched_man_goes_straight_for_the_raider() {
    for difficulty in [Difficulty::Easy, Difficulty::Normal, Difficulty::Hard] {
        let mut went = 0;
        for seed in 0..40 {
            let mut s = Sim::new(Config { difficulty, ..config(seed, Mode::Raid, 7) });
            let mut inputs = ROBOTS;
            inputs[0] = Some(Input::default());
            while s.phase == Phase::Intro {
                s.step(&inputs);
            }
            put(&mut s, 0, v2(3.0, 0.0));
            put(&mut s, 10, v2(4.4, 0.0));
            s.p[10].poise = 0.0;
            inputs[0] = Some(Input { attack: true, ..Input::default() });
            run(&mut s, &inputs, 2);
            inputs[0] = Some(Input::default());
            let grabbing = |s: &Sim| matches!(s.p[10].act, Act::Windup | Act::Tackle | Act::Hold);
            went += (0..150).any(|_| {
                s.step(&inputs);
                s.p[10].touched && grabbing(&s) || s.r().act == Act::Struggle
            }) as u32;
        }
        assert!(went >= 34, "{difficulty:?}: {went} of 40");
    }
}

#[test]
fn nobody_goes_out_gives_up_or_leaves_while_the_raid_is_live() {
    let mut touched = 0;
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let before = (s.phase, s.raid_no, s.out_count, s.outs);
            s.step(&ROBOTS);
            if before.0 != Phase::Raid || s.phase != Phase::Raid || s.raid_no != before.1 {
                continue;
            }
            assert_eq!((s.out_count, s.outs), (before.2, before.3));
            for i in s.defenders() {
                let p = s.p[i];
                let benched = s.outs[i / TEAM].contains(&((i % TEAM) as i8));
                assert_eq!(p.on_mat, !benched, "seed {seed}");
                if p.on_mat {
                    touched += p.touched as u32;
                    assert!(!matches!(p.act, Act::Dejected | Act::Bench | Act::Blown | Act::Down), "seed {seed}: {:?}", p.act);
                    let held = p.act == Act::Hold;
                    let near = if matches!(p.act, Act::Stagger | Act::Rise) { -1.6 } else { 0.0 };
                    let deep = T.court.half_length + if p.act == Act::Rise { 1.0 } else { 0.0 };
                    assert!(held || p.pos.z.abs() < s.side_line() && p.pos.x > near && p.pos.x < deep, "seed {seed}: {:?} {:?}", p.act, p.pos);
                }
            }
        }
    }
    assert!(touched > 1000);
}

#[test]
fn the_touched_are_out_only_if_he_gets_home() {
    let mut home = quiet(Mode::Match, 7);
    cross(&mut home);
    touch(&mut home, 2);
    assert_eq!(home.out_count, [0, 0]);
    assert_eq!(go_home(&mut home).count, 2);
    assert_eq!(home.out_count, [0, 2]);

    let mut stopped = quiet(Mode::Match, 7);
    cross(&mut stopped);
    touch(&mut stopped, 2);
    stopped.w.breath = 0.0;
    run(&mut stopped, &STILL, 1);
    assert_eq!(stopped.outcome, Outcome::Breathless);
    assert_eq!(stopped.out_count, [1, 0]);
}

#[test]
fn a_twist_on_the_beat_frees_him_and_hammering_does_not() {
    let freed = |tap: &dyn Fn(&Sim, usize) -> bool| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(4.8, 0.0));
        wind_up(&mut s, 9, v2(5.9, 0.0));
        let mut events = vec![];
        for t in 0..240 {
            let attack = s.r().act == Act::Struggle && tap(&s, t);
            events.extend(run(&mut s, &robot(9, hold(0, v2(-1.0, 0.0), attack)), 1));
        }
        assert!(has(&events, EventKind::Grab));
        has(&events, EventKind::BreakFree)
    };
    assert!(freed(&|s, _| (s.heave_t - T.heave_period).abs() < 0.03));
    assert!(!freed(&|_, t| t % 8 < 4));
}

#[test]
fn a_grab_on_an_open_man_holds_harder() {
    let grip = |act: Act| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        wind_up(&mut s, 9, v2(4.2, 0.0));
        while s.p[9].clasp != 1 {
            s.step(&STILL);
        }
        if act == Act::Feint {
            s.w.p[0].go(act);
        }
        s.step(&hold(0, V2::ZERO, act == Act::Feint));
        s.grip
    };
    assert!(grip(Act::Feint) > grip(Act::Move) + 0.05);
}

#[test]
fn only_a_late_dodge_is_a_phantom() {
    for (wait, expect) in [(2, false), (19, true)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(4.0, 0.0));
        wind_up(&mut s, 9, v2(5.3, 0.0));
        s.w.p[9].open_coil = false;
        s.w.p[9].act_span = 0.36;
        run(&mut s, &STILL, wait);
        let mut events = run(&mut s, &press(0, false, true), 1);
        assert_eq!(has(&events, EventKind::Phantom), expect, "after {wait} ticks");
        events = run(&mut s, &STILL, 24);
        assert!(!has(&events, EventKind::Grab), "after {wait} ticks");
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

/// Holds one player's stick and buttons.
fn hold(who: usize, stick: V2, attack: bool) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[who] = Some(Input { stick, attack, ..Input::default() });
    inputs
}

#[test]
fn no_touch_or_dodge_carries_him_over_a_line() {
    for (from, way) in [(v2(2.0, 2.5), v2(0.3, 1.0)), (v2(2.0, -2.5), v2(0.0, -1.0)), (v2(4.0, 0.0), v2(1.0, 0.0)), (v2(4.5, 2.6), v2(0.7, 0.7))] {
        for evade in [false, true] {
            let mut s = quiet(Mode::Raid, 1);
            cross(&mut s);
            put(&mut s, 0, from);
            put(&mut s, 10, v2(5.0, -3.4 * way.z.signum()));
            for t in 0..60 {
                let go = Input { stick: if t < 25 { way } else { V2::ZERO }, attack: !evade && t % 20 < 3, evade: evade && t % 20 < 3, awaken: false };
                let mut inputs = STILL;
                inputs[0] = Some(go);
                s.step(&inputs);
                assert_eq!(s.phase, Phase::Raid, "from {from:?} toward {way:?}, evade {evade}, tick {t}");
                assert!(s.r().pos.z.abs() <= s.side_line() && s.r().pos.x <= T.court.half_length);
            }
        }
    }
}

#[test]
fn a_long_deliberate_push_does_step_out() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 3.8));
    put(&mut s, 10, v2(6.0, -3.4));
    let push = hold(0, v2(0.0, 1.0), false);
    run(&mut s, &push, 30);
    assert_eq!(s.phase, Phase::Raid, "half a second is not deliberate");
    run(&mut s, &push, 60);
    assert_eq!(s.outcome, Outcome::Out);
}

#[test]
fn a_block_from_inside_shoves_him_out_near_the_edge_only() {
    for (z, expect) in [(T.court.half_width - 0.6, true), (0.5, false)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        touch(&mut s, 1);
        put(&mut s, 0, v2(3.0, z));
        put(&mut s, 9, v2(3.0, z - 1.2));
        s.w.p[9].yaw = std::f32::consts::FRAC_PI_2;
        s.step(&press(9, true, false));
        s.w.p[9].tackle = TackleKind::Block;
        let mut events = vec![];
        for _ in 0..60 {
            s.step(&STILL);
            if s.p[9].act == Act::Windup {
                s.w.p[9].tackle = TackleKind::Block;
            }
            events.extend_from_slice(&s.events[..s.event_count]);
        }
        assert!(has(&events, EventKind::Grab));
        assert_eq!(s.phase == Phase::Result && s.outcome == Outcome::Out, expect, "at z {z}");
        if expect {
            assert_eq!(s.r().act, Act::Pinned, "he goes down with the man who drove him out");
            while s.phase == Phase::Result && s.phase_t < 1.4 {
                s.step(&STILL);
                assert!(s.holders() == 0 || s.r().act == Act::Pinned, "he is up with a man still on him");
                assert!(s.r().pos.z < T.court.half_width + 0.1);
            }
            assert!(s.holders() == 0 && s.r().act == Act::Rise, "{:?}", s.r().act);
        }
    }
}

#[test]
fn a_thumb_just_after_contact_still_slips_the_grip() {
    for (late, expect) in [(1, true), (T.clasp_ticks as usize + 8, false)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        wind_up(&mut s, 9, v2(4.2, 0.0));
        while s.p[9].clasp == 0 {
            s.step(&STILL);
            assert_eq!(s.phase, Phase::Raid);
        }
        run(&mut s, &STILL, late - 1);
        run(&mut s, &press(0, false, true), 1);
        let grabbed = s.r().act == Act::Struggle;
        assert_eq!(!grabbed, expect, "{late} ticks after contact");
    }
}

#[test]
fn a_late_release_is_still_a_touch() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 0.0));
    put(&mut s, 10, v2(3.6, 0.3));
    let mut events = run(&mut s, &press(0, true, false), 14);
    events.extend(run(&mut s, &STILL, 18));
    assert!(has(&events, EventKind::Tag));
}

#[test]
fn a_press_during_a_hit_stop_is_not_lost() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(2.0, 0.0));
    s.w.stop = 14;
    run(&mut s, &press(0, false, true), 2);
    let events = run(&mut s, &STILL, 3);
    assert!(has(&events, EventKind::Dodge) || s.r().act == Act::Dodge);
    s.w.p[0].go(Act::Awaken);
    s.w.p[0].act_span = 0.05;
    s.w.stop = 14;
    run(&mut s, &press(0, false, true), 2);
    let events = run(&mut s, &STILL, 22);
    assert!(has(&events, EventKind::Dodge));
}

#[test]
fn a_feint_keeps_him_moving() {
    let mut s = quiet(Mode::Raid, 1);
    cross(&mut s);
    put(&mut s, 0, v2(1.0, 0.0));
    put(&mut s, 10, v2(6.0, 3.4));
    let go = hold(0, v2(1.0, 0.0), true);
    run(&mut s, &go, 15);
    for _ in 0..25 {
        s.step(&go);
        assert!(s.r().vel.len() > 2.0, "{:?} at {:?}", s.r().act, s.r().vel);
    }
}

#[test]
fn power_ups_change_the_clock() {
    let burnt = |ready: &dyn Fn(&mut Sim), inputs: [Option<Input>; PLAYERS]| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        s.w.breath = 10.0;
        ready(&mut s);
        run(&mut s, &inputs, 60);
        (10.0 - s.breath, s.flow, s.pace)
    };
    let (calm, flow, _) = burnt(&|_| (), STILL);
    assert!((calm - 1.0).abs() < 0.05 && flow == 1.0);
    let (feinting, flow, pace) = burnt(&|_| (), press(0, true, false));
    assert!(feinting > calm * 1.2 && flow == 1.0 && pace == 1.0);
    let (awake, flow, pace) = burnt(&|s| s.w.p[0].awake_t = 6.0, STILL);
    assert!(awake < calm * 0.6 && flow < 0.9 && pace == 1.0);
    let (rallied, ..) = burnt(&|s| s.w.rally_t = 6.0, STILL);
    assert!(rallied > calm * 1.4);
}

#[test]
fn the_last_three_rise_once() {
    let mut s = quiet(Mode::Raid, 3);
    cross(&mut s);
    touch(&mut s, 1);
    s.step(&STILL);
    assert!(s.stood && s.last_stand());
    run(&mut s, &STILL, 2);
    assert!(s.flow < 0.6);
    run(&mut s, &STILL, 60);
    assert_eq!(s.flow, 1.0);
}

#[test]
fn a_persons_tackle_is_a_snatch_or_a_dive() {
    for (held, from, expect) in [(2, 1.7, true), (2, 3.6, false), (48, 3.6, true)] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(2.0, 0.0));
        put(&mut s, 9, v2(2.0 + from, 0.0));
        put(&mut s, 10, v2(5.0, -2.0));
        let mut events = run(&mut s, &press(9, true, false), held);
        events.extend(run(&mut s, &STILL, 40));
        assert_eq!(has(&events, EventKind::Grab), expect, "held {held} ticks from {from} m");
    }
}

#[test]
fn a_full_team_meter_rallies_the_defence() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    s.w.meter[1] = 1.0;
    let mut inputs = STILL;
    inputs[9] = Some(Input { awaken: true, ..Input::default() });
    let events = run(&mut s, &inputs, 2);
    assert!(events.iter().any(|e| e.kind == EventKind::Awaken && e.actor == 9));
    assert!(s.meter[1] < 0.1 && s.fired_up());
}

#[test]
fn the_seat_moves_on_only_when_its_man_is_done() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 1.0));
    put(&mut s, 12, v2(3.5, 2.4));
    assert_eq!(s.best_placed(1, 8), 8);
    s.w.p[8].go(Act::Down);
    assert_eq!(s.best_placed(1, 8), 12);
    assert_eq!(s.best_placed(0, 3), 0);
}

#[test]
fn a_person_who_missed_takes_over_the_man_with_the_grip() {
    let mut s = clinched();
    assert_eq!(s.best_placed(1, 9), 9);
    let near = s.p[0].pos + v2(0.0, 1.2);
    put(&mut s, 8, near);
    assert_eq!(s.best_placed(1, 8), 8);
    s.w.p[8].start(Act::Whiff, 0.8, 0.0);
    assert_eq!(s.best_placed(1, 8), 9);
}

#[test]
fn men_join_the_person_they_play_for() {
    let mut joined = 0;
    for seed in 0..30 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        inputs[9] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        put(&mut s, 0, v2(3.4, 0.0));
        run(&mut s, &inputs, 25);
        put(&mut s, 9, v2(5.2, 0.6));
        inputs[9] = Some(Input { attack: true, ..Input::default() });
        run(&mut s, &inputs, 45);
        inputs[9] = Some(Input::default());
        let events = run(&mut s, &inputs, 60);
        joined += events.iter().any(|e| matches!(e.kind, EventKind::Telegraph | EventKind::Grab) && e.actor != 9) as u32;
    }
    assert!(joined >= 24, "{joined} of 30");
}

#[test]
fn danger_breathes() {
    let (mut low, mut high, mut all) = (0, 0, 0);
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Raid, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase == Phase::Raid && s.r().act != Act::Struggle {
                all += 1;
                low += (s.danger < 0.25) as u32;
                high += (s.danger > 0.6) as u32;
            }
        }
    }
    let share = |n: u32| n as f32 / all as f32;
    assert!((0.4..0.85).contains(&share(low)) && (0.05..0.3).contains(&share(high)), "low {} high {}", share(low), share(high));
}

#[test]
fn nobody_lets_him_loiter() {
    for seed in 0..40 {
        let mut s = Sim::new(Config { difficulty: Difficulty::Easy, ..config(seed, Mode::Raid, 7) });
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        put(&mut s, 0, v2(3.0, 0.0));
        let events = run(&mut s, &inputs, 150);
        assert!(has(&events, EventKind::Telegraph), "seed {seed}");
    }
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
fn typescript_names_and_offsets_are_current() {
    let mut now = String::new();
    super_sim::abi::typescript(&mut now).unwrap();
    assert_eq!(now, include_str!("../../../src/sim/abi.ts"), "run super/sim/build.mjs");
}

#[test]
fn a_match_ends_with_the_winners_lined_up_and_moving() {
    let mut s = Sim::new(Config { mode: Mode::Match, ..Config::default() });
    while s.phase != Phase::Over {
        s.step(&[None; PLAYERS]);
    }
    let won = (s.score[1] > s.score[0]) as u8;
    let level = s.score[0] == s.score[1];
    let before = s.p[0].act_t;
    s.step(&[None; PLAYERS]);
    assert!(s.p[0].act_t > before);
    for p in &s.p {
        assert!(p.on_mat);
        let act = if p.side == won { Act::Celebrate } else { Act::Dejected };
        assert_eq!(p.act, if level { Act::Ready } else { act });
    }
}

#[test]
fn a_held_man_goes_down_within_two_seconds_and_crawls_for_the_line() {
    for z in [-2.0, 0.0, 1.5] {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(4.0, z));
        wind_up(&mut s, 9, v2(5.3, z));
        let mut home = STILL;
        home[0] = Some(Input { stick: v2(-1.0, 0.0), ..Input::default() });
        let caught = (0..60).find(|_| has(&run(&mut s, &STILL, 1), EventKind::Grab)).is_some();
        assert!(caught && s.low == 0.0, "from {z}: grabbed on his feet");
        let home = robot(9, home);
        run(&mut s, &home, 96);
        assert_eq!((s.p[0].act, s.p[9].act, s.low), (Act::Struggle, Act::Hold, 1.0), "from {z}");
        let from = s.p[0].pos.x;
        run(&mut s, &home, 20);
        assert!(s.p[0].pos.x < from - 0.05, "from {z}: {from:?} to {}", s.p[0].pos.x);
    }
}

#[test]
fn a_touch_goes_to_the_marked_man_and_the_mark_does_not_flit() {
    let mut s = quiet(Mode::Raid, 2);
    cross(&mut s);
    s.w.tags = 1;
    s.w.stood = true;
    put(&mut s, 0, v2(4.0, 0.0));
    let men: Vec<usize> = (7..14).filter(|&i| s.p[i].on_mat).collect();
    put(&mut s, men[0], v2(5.3, 0.6));
    put(&mut s, men[1], v2(5.3, -0.6));
    let mut seen = Vec::new();
    for t in 0..24 {
        let mut drift = STILL;
        drift[0] = Some(Input { stick: v2(0.35, if t % 4 < 2 { 0.12 } else { -0.12 }), ..Input::default() });
        run(&mut s, &drift, 1);
        seen.push(s.w.mark);
    }
    let man = s.w.mark;
    assert!(man != NOBODY && seen.iter().all(|&m| m == man), "{seen:?}");
    let mut events = run(&mut s, &press(0, true, false), 2);
    events.extend(run(&mut s, &STILL, 12));
    assert_eq!(events.iter().find(|e| e.kind == EventKind::Tag).unwrap().target, man);
}

#[test]
fn he_gets_up_off_the_mat_before_he_runs() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.2, 0.0));
    assert!(has(&run(&mut s, &STILL, 40), EventKind::Grab));
    s.w.low = 1.0;
    s.w.grip = 0.01;
    s.w.heave_t = T.heave_period - TICK;
    let freed = run(&mut s, &press(0, true, false), 1);
    assert!(has(&freed, EventKind::BreakFree));
    assert_eq!(s.p[0].act, Act::Burst);
    run(&mut s, &STILL, 60);
    assert_eq!(s.p[0].act, Act::Move);
}

#[test]
fn help_comes_quicker_than_the_first_tackle() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.2, 0.0));
    assert!(has(&run(&mut s, &STILL, 40), EventKind::Grab));
    let mut others = ROBOTS;
    others[0] = STILL[0];
    let helper = (0..240).find_map(|_| {
        run(&mut s, &others, 1);
        (7..14).find(|&i| s.p[i].act == Act::Windup)
    });
    let helper = helper.expect("nobody came to help");
    let free = T.level(s.w.config.difficulty).windup * T.hold(s.p[helper].tackle).windup;
    assert!(s.p[helper].act_span < free * 0.6, "{} against {free}", s.p[helper].act_span);
}

#[test]
fn nobody_climbs_over_the_head_of_a_floored_man() {
    let mut late = 0;
    let mut over = 0;
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let down = s.low > 0.5;
            s.step(&ROBOTS);
            for e in s.events[..s.event_count].iter().filter(|e| down && e.kind == EventKind::Telegraph) {
                let from = (s.p[e.actor as usize].pos - s.r().pos).norm_or(V2::ZERO);
                late += 1;
                over += (from.dot(s.r().facing()) > 0.5) as u32;
            }
        }
    }
    assert!(late > 20 && over * 10 < late, "{over} of {late}");
}

#[test]
fn nobody_celebrates_in_the_legs_of_a_man_on_the_mat() {
    let mut seen = 0;
    let mut inside = 0;
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Result || s.low < 0.5 || (s.phase_t - 0.7).abs() > TICK {
                continue;
            }
            for i in s.defenders().filter(|&i| s.p[i].act == Act::Celebrate && s.p[i].on_mat) {
                for j in s.defenders().filter(|&j| s.p[j].act == Act::Hold) {
                    let feet = s.p[j].pos + (s.p[j].pos - s.r().pos).norm_or(V2::ZERO) * 0.8;
                    seen += 1;
                    inside += ((s.p[i].pos - feet).len() < 0.45) as u32;
                }
            }
        }
    }
    assert!(seen > 50 && inside * 50 < seen, "{inside} of {seen}");
}

#[test]
fn nobody_stands_in_a_man_who_lies_there_after_a_raid() {
    let (mut near, mut inside) = (0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Result || s.phase_t < 0.5 {
                continue;
            }
            for lying in s.p.iter().filter(|p| p.act == Act::Down) {
                for gap in s.p.iter().filter(|p| p.solid()).map(|p| (p.pos - lying.pos).len()) {
                    near += (gap < 1.5) as u32;
                    inside += (gap < 0.4) as u32;
                }
            }
        }
    }
    assert!(near > 500 && inside * 100 < near, "{inside} of {near}");
}

#[test]
fn a_dive_at_a_floored_raider_ends_on_him() {
    let (mut on, mut short) = (0, 0);
    for seed in 0..80 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let was = s.p.map(|p| p.act);
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.r().act != Act::Struggle || s.low < 0.5 {
                continue;
            }
            for i in s.defenders().filter(|&i| was[i] == Act::Tackle) {
                on += (s.p[i].act == Act::Hold) as u32;
                short += (s.p[i].act == Act::Whiff && (s.p[i].pos - s.r().pos).len() > 1.1) as u32;
            }
        }
    }
    assert!(on > 100 && short * 50 < on, "{short} fell short, {on} got him");
}

#[test]
fn defenders_keep_out_of_each_others_way() {
    let mut pairs = [0u32; 3];
    let mut close = [0u32; 3];
    for seed in 0..90 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid {
                continue;
            }
            let k = if s.r().act == Act::Struggle { 2 } else { (s.r().vel.x < -2.2) as usize };
            let free = |i: usize| s.p[i].active() && s.p[i].act == Act::Move;
            for i in s.defenders().filter(|&i| free(i)) {
                let near = s.defenders().filter(|&j| j != i && free(j)).map(|j| (s.p[i].pos - s.p[j].pos).len()).fold(9.0, f32::min);
                pairs[k] += 1;
                close[k] += (near < 0.8) as u32;
            }
        }
    }
    let share = [0, 1, 2].map(|k| close[k] as f32 / pairs[k] as f32);
    assert!(share.iter().zip([0.068, 0.077, 0.055]).all(|(&x, most)| x < most), "{share:?} of {pairs:?}");
}

#[test]
fn a_floored_raider_has_nobody_under_his_chest() {
    let mut down = 0;
    for seed in 0..30 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.low < 1.0 || s.r().act != Act::Struggle {
                continue;
            }
            down += 1;
            for i in s.defenders().filter(|&i| s.p[i].act == Act::Hold && s.p[i].act_t > 0.6) {
                let ahead = -s.p[i].offset.norm_or(V2::ZERO).x;
                assert!(ahead < 0.2, "seed {seed} tick {}: {ahead}", s.tick);
            }
        }
    }
    assert!(down > 200, "{down}");
}

#[test]
fn the_man_who_made_the_catch_gets_up_to_celebrate() {
    let mut caught = 0;
    for seed in 0..12 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let mut first: Vec<usize> = vec![];
        while s.phase != Phase::Over {
            let was = s.phase;
            s.step(&ROBOTS);
            if s.phase == Phase::Raid && s.holders() == 0 {
                first.clear();
            } else if s.phase == Phase::Raid && first.is_empty() {
                first = s.defenders().filter(|&i| s.p[i].act == Act::Hold).collect();
            }
            if was == Phase::Result && s.outcome == Outcome::Caught && s.phase_t > T.result_caught - 2.0 * TICK && s.phase_t < T.result_caught {
                assert!(first.iter().any(|&i| s.p[i].act == Act::Celebrate), "seed {seed} tick {}", s.tick);
                assert!(!s.p.iter().any(|p| p.on_mat && matches!(p.act, Act::Hold | Act::Pinned)), "seed {seed} tick {}: nobody still lies there", s.tick);
                caught += 1;
            }
        }
    }
    assert!(caught > 10, "{caught}");
}

#[test]
fn nobody_jumps_when_a_hold_ends_over_the_midline() {
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let (was, phase) = (s.p, s.phase);
            s.step(&ROBOTS);
            if phase == Phase::Intro || s.phase == Phase::Intro || s.phase == Phase::Over {
                continue;
            }
            for i in s.defenders() {
                let (a, b) = (&was[i], &s.p[i]);
                let far = (b.pos - a.pos).len();
                assert!(!a.on_mat || !b.on_mat || far < 0.35, "seed {seed} tick {} man {i} {:?} to {:?}: {far} m", s.tick, a.act, b.act);
            }
        }
    }
}

#[test]
fn a_raider_who_got_home_has_room_to_celebrate() {
    let mut home = 0;
    for seed in 0..20 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Result || s.outcome != Outcome::Escape || s.r().act != Act::Celebrate || s.r().act_t < 0.3 {
                continue;
            }
            home += 1;
            let mates = s.raiding as usize * TEAM;
            for i in (mates..mates + TEAM).filter(|&i| i != s.raider as usize && s.p[i].on_mat) {
                let gap = (s.p[i].pos - s.r().pos).len();
                assert!(gap > 0.8, "seed {seed} tick {}: man {i} at {gap} m", s.tick);
            }
        }
    }
    assert!(home > 500, "{home}");
}

#[test]
fn a_person_who_holds_the_raider_gets_help() {
    let (mut holds, mut alone) = (0, 0);
    for seed in 0..150 {
        let mut s = Sim::new(Config { difficulty: Difficulty::Easy, ..config(seed, Mode::Match, 7) });
        let mut helped = None;
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            // The nearest man stands in for a person until somebody has hold.
            let at = s.r().pos;
            let far = |i: usize| (s.p[i].pos - at).len();
            let near = s.defenders().filter(|&i| s.p[i].active()).min_by(|&a, &b| far(a).total_cmp(&far(b)));
            let held = s.holders();
            for i in s.defenders() {
                s.p[i].human = if held > 0 { s.p[i].act == Act::Hold } else { near == Some(i) };
            }
            if s.phase == Phase::Raid && held > 0 {
                helped = Some(helped.unwrap_or(false) || held > 1);
            } else if let Some(h) = helped.take() {
                holds += 1;
                alone += !h as u32;
            }
        }
    }
    assert!(holds > 1000 && alone * 100 < holds * 32, "{alone} of {holds}");
}

#[test]
fn defenders_work_in_linked_pairs() {
    let (mut free, mut paired, mut apart, mut crowded) = (0u32, 0u32, 0.0f32, 0u32);
    for seed in 0..12 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.r().act == Act::Struggle {
                continue;
            }
            for i in s.defenders().filter(|&i| s.p[i].active()) {
                free += 1;
                let Some(j) = s.linked(i) else {
                    continue;
                };
                assert_eq!(s.linked(j), Some(i));
                assert!(!s.p[i].touched && matches!(s.p[i].act, Act::Move | Act::Ready), "{:?}", s.p[i].act);
                let d = (s.p[i].pos - s.p[j].pos).len();
                paired += 1;
                apart += d;
                crowded += (d < 0.8) as u32;
            }
        }
    }
    let (share, apart, crowded) = (paired as f32 / free as f32, apart / paired as f32, crowded as f32 / paired as f32);
    assert!(share > 0.4, "linked {share}");
    assert!((1.0..1.35).contains(&apart), "{apart} m");
    assert!(crowded < 0.05, "crowded {crowded}");
}

/// A raider on his way home at `speed` with a linked pair, 7 and 8, across his path.
fn into_the_chain(speed: f32, evade: bool) -> Sim {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    for i in 9..14 {
        put(&mut s, i, v2(6.0, i as f32 * 0.8 - 9.5));
    }
    put(&mut s, 0, v2(3.4, 0.0));
    s.w.tags = 1;
    s.w.p[0].vel = v2(-speed, 0.0);
    for (i, z) in [(7, -0.62), (8, 0.62)] {
        put(&mut s, i, v2(2.0, z));
        s.w.p[i].yaw = 0.0;
        s.w.p[i].brain.nerve = 1.0;
        s.w.squad.pairs[i - 7] = if i == 7 { 1 } else { 0 };
    }
    let mut hands = STILL;
    for t in 0..50 {
        hands[0] = Some(Input { stick: v2(-1.0, 0.0), evade: evade && t == 6, ..Input::default() });
        s.step(&hands);
        if s.r().act == Act::Struggle {
            break;
        }
    }
    s
}

#[test]
fn joined_arms_stop_a_runner_but_not_one_who_goes_over_or_under() {
    assert_eq!(into_the_chain(6.0, false).r().act, Act::Struggle);
    let over = into_the_chain(6.0, true);
    assert!(over.r().act != Act::Struggle && over.r().pos.x < 1.4, "{:?} at {}", over.r().act, over.r().pos.x);
    assert_eq!(over.linked(7), None);
}

#[test]
fn the_raiders_men_watch_him_from_their_own_half_and_do_not_stand_still() {
    let (mut frames, mut away, mut close) = (0u32, 0u32, 0u32);
    for seed in 0..12 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let mut walked = [0.0f32; PLAYERS];
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid {
                walked = [0.0; PLAYERS];
                continue;
            }
            let side = s.raiding as usize * TEAM;
            let mates: Vec<usize> = (side..side + TEAM).filter(|&i| s.p[i].on_mat && !s.p[i].raider).collect();
            for &i in &mates {
                let p = &s.p[i];
                assert_eq!(p.act, Act::Watch);
                assert!(p.pos.x < -0.5 && p.pos.x > -T.court.half_length && p.pos.z.abs() < T.court.half_width - T.court.lobby, "{:?}", p.pos);
                assert!(p.vel.len() < 3.2, "{} m/s", p.vel.len());
                walked[i] += p.vel.len() * TICK;
                frames += 1;
                away += (wrap((s.r().pos - p.pos).yaw() - p.yaw).abs() > 0.8) as u32;
                close += mates.iter().any(|&j| j != i && (s.p[j].pos - p.pos).len() < 0.7) as u32;
            }
            if s.time > 7.0 && s.time - TICK < 7.0 && mates.len() > 3 {
                assert!(mates.iter().any(|&i| walked[i] > 0.5), "seed {seed}: {walked:?}");
            }
        }
    }
    assert!(away * 50 < frames && close * 50 < frames, "{away} looked away and {close} crowded of {frames}");
}

#[test]
fn the_score_and_the_empties_choose_the_set_up() {
    let guard = |defending: u8, raiding: u8, empties: u8, raid_no: u8| {
        let mut s = Sim::new(Config { raids: 30, ..config(3, Mode::Match, 7) });
        s.w.raid_no = raid_no;
        // The second raid of the pair is the other side's, so side 0 defends it.
        s.w.score = [defending, raiding];
        s.w.empties = [0, empties];
        while s.raiding == 0 {
            s.w.score = [defending, raiding];
            s.w.empties[1] = empties;
            s.step(&STILL);
        }
        s.squad.guard
    };
    assert_eq!(guard(10, 10, 2, 5), Guard::Deep);
    assert_eq!(guard(30, 10, 0, 26), Guard::Deep);
    assert_eq!(guard(10, 30, 0, 26), Guard::High);
}

/// Two clean dodges in a row, each at the last instant.
fn charge(s: &mut Sim) {
    for who in [8, 9] {
        put(s, 0, v2(3.0, 0.0));
        s.w.p[0].stamina = 1.0;
        s.w.breath = 9.0;
        wind_up(s, who, v2(4.3, 0.0));
        s.w.p[who].open_coil = false;
        s.w.p[who].act_span = 0.36;
        run(s, &STILL, 19);
        assert!(s.view_warning().is_some_and(|(clean, _)| clean));
        let events = run(s, &press(0, false, true), 1);
        assert!(has(&events, EventKind::Phantom) && !has(&events, EventKind::Zone));
        s.w.phantom = 0;
        run(s, &STILL, 60);
        put(s, who, v2(6.0, who as f32 - 9.5));
        s.w.p[who].start(Act::Move, 0.0, 0.0);
    }
}

fn power(who: usize) -> [Option<Input>; PLAYERS] {
    let mut inputs = STILL;
    inputs[who] = Some(Input { awaken: true, ..Input::default() });
    inputs
}

#[test]
fn two_clean_dodges_charge_the_zone_and_he_opens_it_himself() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    assert!(!has(&run(&mut s, &power(0), 2), EventKind::Zone));
    run(&mut s, &STILL, 12);
    let mut opened = Vec::new();
    for _ in 0..2 {
        charge(&mut s);
        assert_eq!((s.reads, s.zone), (T.zone_reads, 0));
        assert!(has(&run(&mut s, &power(0), 1), EventKind::Zone));
        let mut dark = 0;
        while s.opening > 0 {
            run(&mut s, &STILL, 1);
            assert!(s.flow < 0.1);
            dark += 1;
        }
        opened.push(dark);
        assert_eq!(s.reads, 0);
        s.w.zone = 0;
        run(&mut s, &STILL, 60);
    }
    assert!((20..50).contains(&opened[0]) && opened[1] == 0, "{opened:?}");
}

#[test]
fn the_zone_breaks_a_hold() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    s.w.reads = T.zone_reads;
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.0, 0.0));
    while s.r().act != Act::Struggle {
        s.step(&STILL);
    }
    let events = run(&mut s, &power(0), 12);
    assert!(has(&events, EventKind::BreakFree) && has(&events, EventKind::Zone));
    assert_ne!(s.r().act, Act::Struggle);
}

#[test]
fn the_power_rallies_the_defence_when_he_defends() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(3.0, 0.0));
    s.w.reads = T.zone_reads;
    assert!(has(&run(&mut s, &power(9), 2), EventKind::Awaken));
    assert!(s.reads == 0 && s.fired_up());
}

#[test]
fn a_spent_raider_dodges_without_being_safe() {
    let safe = |stamina: f32| {
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        s.w.p[0].stamina = stamina;
        run(&mut s, &press(0, false, true), 1);
        assert!(s.r().stamina < stamina.max(0.01));
        s.r().safe_t > 0.0
    };
    assert!(safe(1.0) && !safe(0.05));
}

/// A robot raider in reach of a person: how long the touch is shown, and what a dodge at `at` seconds before it does.
fn reached_for(seed: u32, at: f32) -> Option<(usize, bool, bool)> {
    let mut s = Sim::new(config(seed, Mode::Raid, 1));
    let mut inputs = ROBOTS;
    inputs[10] = Some(Input::default());
    let (mut shown, mut pressed) = (0, false);
    for _ in 0..1500 {
        inputs[10] = Some(Input::default());
        if let Some((_, eta)) = s.view_warning() {
            shown += 1;
            if eta <= at && !pressed {
                pressed = true;
                inputs[10] = Some(Input { evade: true, ..Input::default() });
            }
        }
        s.step(&inputs);
        let events = &s.events[..s.event_count];
        if events.iter().any(|e| e.kind == EventKind::Phantom && e.actor == 10) {
            return Some((shown, true, false));
        }
        if events.iter().any(|e| e.kind == EventKind::Tag && e.target == 10) {
            return Some((shown, false, true));
        }
        if s.phase != Phase::Raid && shown > 0 {
            return None;
        }
    }
    None
}

#[test]
fn a_person_sees_a_touch_coming_and_can_let_it_go_past() {
    let (mut slipped, mut tagged, mut late) = (0, 0, 0);
    for seed in 0..160 {
        if let Some((shown, clean, hit)) = reached_for(seed, 0.12) {
            assert!(!clean || shown >= 10, "seed {seed}: {shown} ticks of warning");
            slipped += clean as u32;
            tagged += hit as u32;
        }
        late += reached_for(seed, -1.0).is_some_and(|(_, _, hit)| hit) as u32;
    }
    assert!(slipped > 3 * tagged && slipped > 10, "slipped {slipped}, tagged {tagged}");
    assert!(late > 10, "{late} touches land on a man who does nothing");
}

#[test]
fn a_man_who_dives_at_a_feint_is_shown_up_once() {
    let mut broke = 0;
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Raid, 1));
        let mut inputs = ROBOTS;
        inputs[0] = Some(Input::default());
        while s.phase == Phase::Intro {
            s.step(&inputs);
        }
        put(&mut s, 0, v2(2.6, 0.0));
        put(&mut s, 10, v2(4.6, 0.0));
        s.w.p[10].yaw = std::f32::consts::PI;
        inputs[0] = Some(Input { attack: true, ..Input::default() });
        let mut events = run(&mut s, &inputs, 20);
        inputs[0] = Some(Input { stick: v2(-0.4, 1.0), ..Input::default() });
        events.extend(run(&mut s, &inputs, 50));
        let shown = events.iter().filter(|e| e.kind == EventKind::Broke).count();
        assert!(shown <= 1);
        broke += shown;
    }
    assert!(broke >= 8, "{broke}");
}

#[test]
fn turning_back_short_of_the_baulk_line_without_a_touch_is_out() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    put(&mut s, 0, v2(T.commit + 0.4, 0.0));
    run(&mut s, &STILL, 1);
    put(&mut s, 0, v2(0.6, 0.0));
    let events = run(&mut s, &hold(0, v2(-1.0, 0.0), false), 90);
    let end = events.iter().find(|e| e.kind == EventKind::RaidEnd).expect("walking home ends it");
    assert_eq!((end.outcome, s.score), (Outcome::Out, [0, 1]));
}

#[test]
fn a_dodge_does_not_carry_him_home_while_he_owes_a_touch() {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(T.commit + 0.4, 0.0));
    run(&mut s, &STILL, 1);
    put(&mut s, 0, v2(0.9, 0.0));
    let back = Input { stick: v2(-1.0, 0.0), evade: true, ..Input::default() };
    let mut inputs = STILL;
    inputs[0] = Some(back);
    run(&mut s, &inputs, 12);
    run(&mut s, &STILL, 60);
    assert_eq!(s.phase, Phase::Raid);
    assert!(s.r().pos.x > 0.0);
}

#[test]
fn every_edge_of_the_mat_puts_a_deliberate_raider_out() {
    let (far, side) = (T.court.half_length - 0.6, T.court.half_width - T.court.lobby - 0.6);
    for (from, way) in [(v2(2.0, side), v2(0.0, 1.0)), (v2(2.0, -side), v2(0.0, -1.0)), (v2(far, 0.0), v2(1.0, 0.0))] {
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 7, v2(3.0, 0.0));
        put(&mut s, 0, from);
        run(&mut s, &hold(0, way, false), 90);
        assert_eq!(s.outcome, Outcome::Out, "{way:?}");
    }
}

#[test]
fn a_defender_who_steps_off_is_out_and_the_raid_goes_on() {
    let (far, side) = (T.court.half_length - 0.6, T.court.half_width - T.court.lobby - 0.6);
    for (from, way) in [(v2(4.0, side), v2(0.0, 1.0)), (v2(4.0, -side), v2(0.0, -1.0)), (v2(far, 0.0), v2(1.0, 0.0))] {
        let mut s = quiet(Mode::Match, 7);
        cross(&mut s);
        put(&mut s, 9, from);
        let events = run(&mut s, &hold(9, way, false), 90);
        assert!(has(&events, EventKind::Stray), "{way:?}");
        assert_eq!((s.phase, s.score, s.out_count), (Phase::Raid, [1, 0], [0, 1]), "{way:?}");
        assert!(!s.p[9].on_mat);
    }
}

#[test]
fn robots_never_leave_the_mat_by_themselves() {
    for seed in 0..12 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            let events = &s.events[..s.event_count];
            assert!(!has(events, EventKind::Stray), "seed {seed} tick {}", s.tick);
        }
    }
}

#[test]
fn the_last_defender_stepping_off_is_all_out() {
    let mut s = quiet(Mode::Match, 7);
    cross(&mut s);
    for i in 7..13 {
        s.w.p[i].on_mat = false;
        s.w.outs[1][i - 7] = (i - 7) as i8;
    }
    s.w.out_count[1] = 6;
    put(&mut s, 13, v2(T.court.half_length - 0.6, 0.0));
    run(&mut s, &hold(13, v2(1.0, 0.0), false), 90);
    assert_eq!((s.phase, s.outcome, s.score, s.out_count[1]), (Phase::Result, Outcome::Escape, [3, 0], 0));
}

/// Touches thrown at a man standing in front of the raider, out of 40.
fn touched_at(poise: f32, yaw: f32) -> u32 {
    (0..40)
        .filter(|&seed| {
            let mut s = quiet(Mode::Raid, 7);
            s.w.rng = super_sim::math::Rng::new(seed);
            put(&mut s, 0, v2(3.0, 0.0));
            put(&mut s, 10, v2(4.3, 0.0));
            s.w.p[10].poise = poise;
            s.w.p[10].yaw = yaw;
            let mut inputs = STILL;
            inputs[10] = None;
            inputs[0] = Some(Input { attack: true, ..Input::default() });
            run(&mut s, &inputs, 2);
            inputs[0] = Some(Input::default());
            run(&mut s, &inputs, 30);
            s.p[10].touched
        })
        .count() as u32
}

#[test]
fn a_balanced_man_slips_a_touch_unless_he_is_off_balance_or_looking_away() {
    let (set, off, behind) = (touched_at(1.0, std::f32::consts::PI), touched_at(0.0, std::f32::consts::PI), touched_at(1.0, 0.0));
    assert!(set <= 4 && off >= 36 && behind >= 36, "set {set}, off balance {off}, from behind {behind}, of 40");
}

#[test]
fn before_a_touch_only_one_man_warns_at_a_time_on_the_gentle_levels() {
    for difficulty in [Difficulty::First, Difficulty::Easy] {
        for seed in 0..30 {
            let mut s = Sim::new(Config { difficulty, ..config(seed, Mode::Match, 7) });
            // Those who were already coming to help hold him finish what they began when he breaks free.
            let mut loose = 0;
            while s.phase != Phase::Over {
                s.step(&ROBOTS);
                loose = if s.phase == Phase::Raid && s.r().act != Act::Struggle && s.tags == 0 { loose + 1 } else { 0 };
                let warning = s.defenders().filter(|&i| s.p[i].act == Act::Windup && !s.p[i].bit).count();
                assert!(loose < 60 || warning < 2, "{difficulty:?} seed {seed} tick {}", s.tick);
            }
        }
    }
}

#[test]
fn he_touches_the_man_he_steers_at_even_when_another_is_nearer() {
    for side in [1.0, -1.0] {
        let mut s = quiet(Mode::Raid, 2);
        cross(&mut s);
        s.w.tags = 1;
        s.w.stood = true;
        let men: Vec<usize> = (7..14).filter(|&i| s.p[i].on_mat).collect();
        put(&mut s, 0, v2(4.0, 0.0));
        put(&mut s, men[0], v2(4.8, 0.9 * side));
        put(&mut s, men[1], v2(5.1, -1.3 * side));
        let mut toward = STILL;
        toward[0] = Some(Input { stick: v2(0.6, -0.7 * side) * 0.4, ..Input::default() });
        run(&mut s, &toward, 15);
        assert_eq!(s.w.mark, men[1] as i8);
    }
}

#[test]
fn a_leap_lands_before_the_next_move_and_keeps_the_press() {
    for (evade, wait) in [(false, 0.0), (true, T.leap_land)] {
        for early in 1..=(T.leap.span * (1.0 - T.leap_heed) / TICK) as u32 {
            let mut s = quiet(Mode::Raid, 1);
            cross(&mut s);
            put(&mut s, 0, v2(3.0, 0.0));
            let r = &mut s.p[0];
            (r.evade, r.dir, r.power) = (EvadeKind::Leap, v2(-1.0, 0.0), 1.0);
            r.start(Act::Leap, T.leap.span, 0.0);
            while s.p[0].act_span - s.p[0].act_t > early as f32 * TICK {
                run(&mut s, &STILL, 1);
            }
            run(&mut s, &press(0, !evade, evade), 1);
            while s.p[0].act == Act::Leap {
                run(&mut s, &STILL, 1);
            }
            let mut ground = 0.0;
            while s.p[0].act == Act::Move && ground < 1.0 {
                assert_eq!(s.p[0].y, 0.0);
                run(&mut s, &STILL, 1);
                ground += TICK;
            }
            assert_eq!(s.p[0].act == Act::Strike, !evade, "{early}: {:?}", s.p[0].act);
            assert!((wait - TICK..=wait + 2.0 * TICK).contains(&ground), "{early}: {ground}");
        }
    }
}

#[test]
fn a_tackle_goes_for_the_raider_wherever_the_thumb_points() {
    for k in 0..16 {
        let stick = V2::from_yaw(k as f32 * std::f32::consts::TAU / 16.0);
        let mut s = quiet(Mode::Raid, 7);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        wind_up(&mut s, 8, v2(4.7, 0.0));
        let mut inputs = STILL;
        inputs[8] = Some(Input { stick, ..Input::default() });
        while s.p[8].act == Act::Windup {
            run(&mut s, &inputs, 1);
        }
        let to = (s.r().pos - s.p[8].pos).norm_or(V2::ZERO);
        assert!(s.p[8].dir.dot(to) > 0.95, "steered {stick:?} and dived {:?} with the raider at {to:?}", s.p[8].dir);
    }
}

#[test]
fn a_dodge_goes_where_he_steers_and_the_arrow_said_so() {
    for k in 0..16 {
        let stick = V2::from_yaw(k as f32 * std::f32::consts::TAU / 16.0);
        let mut s = quiet(Mode::Raid, 1);
        cross(&mut s);
        put(&mut s, 0, v2(3.0, 0.0));
        let man = (7..14).find(|&i| s.p[i].on_mat).unwrap();
        wind_up(&mut s, man, v2(4.4, 0.0));
        let mut inputs = STILL;
        inputs[0] = Some(Input { stick, ..Input::default() });
        run(&mut s, &inputs, 1);
        let mut out = [0.0; VIEW_LEN];
        view::write(&s, &mut out);
        let arrow = v2(out[view::PLAYERS_AT - 2], out[view::PLAYERS_AT - 1]);
        inputs[0] = Some(Input { stick, evade: true, ..Input::default() });
        run(&mut s, &inputs, 1);
        let went = s.p[0].dir;
        assert!(matches!(s.p[0].act, Act::Dodge | Act::Leap), "{k}: {:?}", s.p[0].act);
        assert!(stick.x > 0.75 || went.dot(stick) > 0.95, "steered {stick:?} and went {went:?}");
        assert!(arrow.dot(went) > 0.97, "the arrow said {arrow:?} and he went {went:?}");
        assert!(stick.x < 0.9 || went.dot(stick) < 0.8, "he dodged into the man");
    }
}

/// One man has hold of the raider in the middle of the half and nobody else comes.
fn clinched() -> Sim {
    let mut s = quiet(Mode::Raid, 7);
    cross(&mut s);
    put(&mut s, 0, v2(4.0, 0.0));
    wind_up(&mut s, 9, v2(5.3, 0.0));
    assert!((0..60).any(|_| has(&run(&mut s, &STILL, 1), EventKind::Grab)));
    s
}

#[test]
fn hammering_the_button_from_the_first_contact_never_tightens_the_grip() {
    let (mut s, mut idle) = (clinched(), clinched());
    for t in 0..70 {
        run(&mut s, &hold(0, V2::ZERO, t % 8 < 4), 1);
        run(&mut idle, &STILL, 1);
        assert_eq!((s.phase, idle.phase), (Phase::Raid, Phase::Raid), "tick {t}");
        assert!(s.grip <= idle.grip + 1e-4, "tick {t}: {} over {}", s.grip, idle.grip);
    }
}

#[test]
fn a_pull_on_the_beat_loosens_the_grip_and_a_squeeze_tightens_it() {
    let after = |who: Option<usize>, steady: bool| {
        let mut s = clinched();
        for t in 0..75 {
            let press = if steady { (s.heave_t - T.heave_period).abs() < 0.03 } else { t % 6 < 3 };
            let inputs = who.map_or(STILL, |i| hold(i, V2::ZERO, press));
            run(&mut s, &inputs, 1);
        }
        s.grip
    };
    let idle = after(None, true);
    assert!(after(Some(0), true) < after(Some(0), false) - 0.1);
    assert!(after(Some(9), true) > idle + 0.05);
}

#[test]
fn a_persons_hold_is_won_by_squeezing_and_lost_by_watching() {
    let ends = |squeeze: bool| {
        let mut s = clinched();
        let mut events = vec![];
        for _ in 0..360 {
            let press = squeeze && (s.heave_t - T.heave_period).abs() < 0.03;
            events.extend(run(&mut s, &robot(0, hold(9, V2::ZERO, press)), 1));
            if has(&events, EventKind::BreakFree) || has(&events, EventKind::RaidEnd) {
                break;
            }
        }
        (has(&events, EventKind::BreakFree), events.iter().any(|e| e.kind == EventKind::RaidEnd && e.outcome == Outcome::Caught))
    };
    assert_eq!((ends(false), ends(true)), ((true, false), (false, true)));
}

#[test]
fn a_touch_brings_a_lunge_before_he_is_home() {
    let (mut touched, mut chased) = (0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(Config { difficulty: Difficulty::Easy, ..config(seed, Mode::Match, 7) });
        let (mut owed, mut met) = (false, false);
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase == Phase::Raid && s.tags > 0 {
                owed = true;
                met |= has(&s.events[..s.event_count], EventKind::Telegraph);
            } else if owed {
                (touched, chased) = (touched + 1, chased + met as u32);
                (owed, met) = (false, false);
            }
        }
    }
    assert!(touched > 300 && chased * 100 > touched * 72, "{chased} of {touched}");
}

#[test]
fn a_press_moves_a_finished_raid_on() {
    let wait = |press: bool| {
        let mut s = quiet(Mode::Match, 7);
        cross(&mut s);
        touch(&mut s, 1);
        put(&mut s, 0, v2(0.2, 0.0));
        run(&mut s, &hold(0, v2(-1.0, 0.0), false), 30);
        assert_eq!(s.phase, Phase::Result);
        (0..600)
            .take_while(|t| {
                s.step(&hold(0, V2::ZERO, press && t % 8 < 4));
                s.phase == Phase::Result
            })
            .count()
    };
    assert!(wait(true) + 20 < wait(false));
}

#[test]
fn a_dive_at_a_held_raider_stops_at_the_men_there() {
    let (mut inside, mut all) = (0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.r().act != Act::Struggle {
                continue;
            }
            let pile: Vec<V2> = s.p.iter().filter(|p| matches!(p.act, Act::Struggle | Act::Hold)).map(|p| p.pos).collect();
            for p in s.p.iter().filter(|p| matches!(p.act, Act::Tackle | Act::Whiff)) {
                all += 1;
                inside += pile.iter().any(|&at| (at - p.pos).len() < 0.4) as u32;
            }
        }
    }
    assert!(all > 3000 && inside * 60 < all, "{inside} of {all}");
}

#[test]
fn a_dive_that_meets_the_pile_goes_no_further() {
    let (mut met, mut slid) = (0, 0);
    for seed in 0..500 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let mut from = [None; PLAYERS];
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            let held = s.phase == Phase::Raid && s.r().act == Act::Struggle;
            for i in s.defenders() {
                let p = s.p[i];
                if !held || !matches!(p.act, Act::Tackle | Act::Whiff) {
                    from[i] = None;
                    continue;
                }
                let touching = s.p.iter().any(|q| matches!(q.act, Act::Struggle | Act::Hold) && (q.pos - p.pos).len() < T.beside);
                if from[i].is_none() && touching {
                    met += 1;
                    from[i] = Some((p.pos, false));
                }
                if let Some((at, false)) = from[i]
                    && p.vel.len() > 2.0
                    && (p.pos - at).len() > 0.6
                {
                    slid += 1;
                    from[i] = Some((at, true));
                }
            }
        }
    }
    assert!(met > 100 && slid * 25 < met, "{slid} of {met}");
}

#[test]
fn the_rest_crowd_round_a_man_who_is_held() {
    let (mut near, mut over, mut all) = (0, 0, 0);
    for seed in 0..120 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.r().act != Act::Struggle || s.held_t < 1.0 {
                continue;
            }
            for i in s.defenders().filter(|&i| s.p[i].active() && s.p[i].act == Act::Move) {
                all += 1;
                let (gap, along) = (s.p[i].pos - s.r().pos, s.r().facing());
                let long = T.half_length * s.low;
                let clear = (gap - along * gap.dot(along).clamp(-long, long)).len();
                near += (clear < 2.0) as u32;
                over += (clear < 0.85) as u32;
            }
        }
    }
    assert!(all > 3000 && near * 10 > all * 8, "{near} of {all}");
    assert!(over * 140 < all, "{over} of {all} crowd his body");
}

#[test]
fn men_who_wait_keep_a_stride_from_a_raider_held_on_his_feet() {
    let (mut close, mut all) = (0, 0);
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Raid || s.r().act != Act::Struggle || s.held_t < 0.15 || s.low > 0.0 {
                continue;
            }
            let grips = s.defenders().filter(|&i| s.p[i].act == Act::Hold).map(|i| s.p[i].pos);
            let grips: Vec<_> = grips.collect();
            for i in s.defenders().filter(|&i| s.p[i].active() && s.p[i].act == Act::Move && s.p[i].brain.plan == Plan::Stalk) {
                all += 1;
                let far = |at: V2| (s.p[i].pos - at).len();
                close += (far(s.r().pos) < 0.85 || grips.iter().any(|&at| far(at) < 0.6)) as u32;
            }
        }
    }
    assert!(all > 3000 && close * 200 < all, "{close} of {all}");
}

#[test]
fn men_drop_on_a_floored_raider_one_by_one_and_add_less_than_a_holder() {
    let (mut heaped, mut floored, mut together) = (0, 0, 0);
    for seed in 0..40 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let (mut down, mut last) = (0, 0);
        while s.phase != Phase::Over {
            let (grip, holders, heap) = (s.grip, s.holders(), s.p.iter().filter(|p| p.heaped && p.act == Act::Hold).count());
            s.step(&ROBOTS);
            assert!(s.holders() <= T.max_holders as usize && s.heap() <= T.heap as usize);
            let landed = s.p.iter().filter(|p| p.heaped && p.act == Act::Hold).count();
            if s.phase == Phase::Raid && landed > heap && s.holders() == holders {
                assert!(s.low >= T.heap_low && s.grip - grip < T.grip_join, "{} to {}", grip, s.grip);
                together += (last > 0 && s.tick - last < 6) as u32;
                last = s.tick;
            }
            down = if s.phase == Phase::Raid && s.low > 0.9 { down + 1 } else { 0 };
            if down == 60 && s.grip > T.heap_grip && s.active() > 4 {
                floored += 1;
                heaped += (s.heap() > 0) as u32;
            }
        }
    }
    assert!(floored > 20 && heaped * 10 > floored * 7 && together == 0, "{heaped} of {floored}, {together} together");
}

#[test]
fn a_man_waiting_for_his_turn_does_not_run_at_the_raiders_shoulder() {
    let (mut raids, mut shadowed) = (0, 0);
    for seed in 0..80 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        let mut near = [0u32; PLAYERS];
        while s.phase != Phase::Over {
            let was = s.phase;
            s.step(&ROBOTS);
            raids += (was == Phase::Intro && s.phase == Phase::Raid) as u32;
            for i in s.defenders() {
                let beside = s.phase == Phase::Raid && s.r().act != Act::Struggle && s.p[i].active() && s.p[i].act == Act::Move && (s.p[i].pos - s.r().pos).len() < 1.0;
                near[i] = if beside { near[i] + 1 } else { 0 };
                shadowed += (near[i] == 30) as u32;
            }
        }
    }
    assert!(shadowed * 12 < raids, "{shadowed} in {raids} raids");
}
#[test]
fn a_man_off_the_ankles_or_out_of_a_pile_gets_up_before_he_runs() {
    let (mut thrown, mut dug_out) = (0, 0);
    for seed in 0..240 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let (was, phase, low) = (s.p, s.phase, s.low);
            s.step(&ROBOTS);
            for i in s.defenders().filter(|&i| was[i].act == Act::Hold && was[i].tackle == TackleKind::Ankle && phase == Phase::Raid && s.phase == Phase::Raid) {
                assert!(matches!(s.p[i].act, Act::Hold | Act::Rise), "seed {seed} tick {} man {i}: {:?}", s.tick, s.p[i].act);
                thrown += (s.p[i].act == Act::Rise) as u32;
            }
            if phase == Phase::Raid && s.phase == Phase::Result && s.outcome == Outcome::Escape && low > 0.5 {
                dug_out += 1;
                assert_eq!(s.r().act, Act::Down, "seed {seed} tick {}", s.tick);
            }
            let before = was[s.raider as usize].act;
            if s.phase == Phase::Result && s.outcome == Outcome::Escape && before != s.r().act {
                match before {
                    Act::Down => assert_eq!(s.r().act, Act::Rise, "seed {seed} tick {}", s.tick),
                    Act::Rise => assert!(s.r().act == Act::Move && s.r().vel.len() < 1.0, "seed {seed} tick {}: {:?} at {:?}", s.tick, s.r().act, s.r().vel),
                    _ => {}
                }
            }
        }
    }
    assert!(thrown > 8 && dug_out > 20, "{thrown} thrown, {dug_out} dug out");
}

#[test]
fn a_raider_who_breaks_free_knocks_back_the_men_round_him() {
    let mut knocked = 0;
    for seed in 0..100 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            let was = s.p;
            let events = run(&mut s, &ROBOTS, 1);
            if s.phase != Phase::Raid || !has(&events, EventKind::BreakFree) {
                continue;
            }
            for i in s.defenders().filter(|&i| was[i].solid() && was[i].act != Act::Hold && (was[i].pos - s.r().pos).len() < T.jolt[1] - 0.3) {
                knocked += 1;
                let out = (was[i].pos - was[s.raider as usize].pos).norm_or(V2::ZERO);
                assert!(s.p[i].act == Act::Stagger && s.p[i].vel.dot(out) > 1.0, "seed {seed} tick {} man {i}: {:?} at {:?}", s.tick, s.p[i].act, s.p[i].vel);
            }
        }
    }
    assert!(knocked > 20, "{knocked}");
}

#[test]
fn a_touch_is_a_reach_and_not_a_bump() {
    let (mut touches, mut close) = (0, 0);
    for seed in 0..60 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        while s.phase != Phase::Over {
            for e in run(&mut s, &ROBOTS, 1).iter().filter(|e| e.kind == EventKind::Tag) {
                touches += 1;
                close += ((s.p[e.target as usize].pos - s.r().pos).len() < 0.85) as u32;
            }
        }
    }
    assert!(touches > 500 && close * 5 < touches, "{close} of {touches}");
}

#[test]
fn a_raider_who_breaks_free_on_the_mat_gets_up_before_he_sprints() {
    let mut tops = vec![];
    for seed in 0..150 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let (mut low, mut loose) = (0.0, None);
        while s.phase != Phase::Over {
            let events = run(&mut s, &ROBOTS, 1);
            if has(&events, EventKind::BreakFree) && low > 0.5 {
                loose = Some((s.tick, 0.0f32));
            }
            low = s.low;
            let Some((since, top)) = loose else { continue };
            let up = s.phase == Phase::Raid && matches!(s.r().act, Act::Burst | Act::Move);
            loose = Some((since, top.max(s.r().vel.len())));
            if !up || s.tick - since == 32 {
                loose = None;
                tops.push(top);
            }
        }
    }
    tops.sort_by(f32::total_cmp);
    let usual = tops[tops.len() / 2];
    assert!(tops.len() > 8 && usual < 2.3, "{usual} m/s of {}", tops.len());
}

#[test]
fn a_hold_brings_the_next_man_at_once_and_from_a_free_side() {
    let (mut waits, mut dives, mut over) = (vec![], 0, 0);
    for seed in 700..880 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        let mut held = None;
        let mut was = s.p.map(|p| p.act);
        while s.phase != Phase::Over {
            run(&mut s, &ROBOTS, 1);
            if s.r().act != Act::Struggle {
                held = None;
            } else if held.is_none() {
                held = Some((s.tick, s.holders() > 1));
            }
            if let Some((since, false)) = held
                && s.holders() > 1
            {
                waits.push(s.tick - since);
                held = Some((since, true));
            }
            for i in s.defenders().filter(|&i| held.is_some() && s.p[i].act == Act::Tackle && was[i] != Act::Tackle && !s.p[i].heaped) {
                let bearing = |i: usize| (s.p[i].pos - s.r().pos).norm_or(V2::ZERO);
                dives += 1;
                over += s.defenders().any(|j| j != i && s.p[j].act == Act::Hold && bearing(j).dot(bearing(i)) > 0.75) as u32;
            }
            was = s.p.map(|p| p.act);
        }
    }
    waits.sort_unstable();
    let late = waits[waits.len() * 3 / 4];
    assert!(late < 90, "three in four second men should be on him within {late} ticks");
    assert!(over * 100 < dives * 19, "{over} of {dives} went in over a team mate");
}

/// He has been over the line, stepped back from it untested, and stands with his toes on it again.
fn back_on_the_line(seed: u32, x: f32) -> (Sim, [Option<Input>; PLAYERS]) {
    let mut s = Sim::new(Config { difficulty: Difficulty::Easy, ..config(seed, Mode::Raid, 7) });
    let mut inputs = ROBOTS;
    inputs[0] = Some(Input::default());
    while s.phase == Phase::Intro {
        s.step(&inputs);
    }
    for x in [0.5, 0.0, x] {
        put(&mut s, 0, v2(x, 0.0));
        run(&mut s, &inputs, 2);
    }
    assert!(s.phase == Phase::Raid && s.tags == 0 && s.r().act == Act::Move);
    (s, inputs)
}

#[test]
fn a_raider_who_scores_on_the_midline_is_home_when_he_goes_home() {
    for (k, x) in [-0.3, 0.0, 0.1, 0.14].into_iter().enumerate() {
        for grabbed in [false, true].into_iter().filter(|g| !g || x < 0.12) {
            let (mut s, mut inputs) = back_on_the_line(k as u32, x);
            if grabbed {
                wind_up(&mut s, 10, v2(x + 1.2, 0.0));
                run(&mut s, &press(0, false, false), 40);
            } else {
                put(&mut s, 10, v2(x + 0.9, 0.0));
                inputs[0] = Some(Input { attack: true, ..Input::default() });
                run(&mut s, &inputs, 3);
                inputs[0] = Some(Input::default());
                run(&mut s, &inputs, 20);
            }
            assert_eq!(s.tags == 0, grabbed, "{x} {grabbed}: a man in his own half cannot be caught");
            for t in 0..600 {
                inputs[0] = Some(Input { stick: v2(-1.0, 0.0), attack: t % 6 < 3, ..Input::default() });
                run(&mut s, &inputs, 1);
                if s.phase != Phase::Raid {
                    break;
                }
                assert!(s.r().pos.x > -2.0, "{x} {grabbed}: home with a point and still playing");
            }
        }
    }
}

#[test]
fn dipping_a_toe_over_the_line_and_back_draws_nobody_to_touch() {
    for difficulty in [Difficulty::First, Difficulty::Easy, Difficulty::Normal, Difficulty::Hard] {
        let mut scored = 0;
        for seed in 0..20 {
            let mut s = Sim::new(Config { difficulty, ..config(seed, Mode::Raid, 7) });
            let (mut inputs, mut out) = (ROBOTS, true);
            while s.phase != Phase::Over {
                let at = s.r().pos;
                out = if out { at.x < 0.9 } else { at.x < -0.2 };
                let near = s.defenders().any(|i| s.p[i].on_mat && (s.p[i].pos - at).len() < 1.4);
                let way = if out && s.tags == 0 { 1.0 } else { -1.0 };
                inputs[0] = Some(Input { stick: v2(way, 0.0), attack: near && s.tick % 12 < 2, ..Input::default() });
                s.step(&inputs);
            }
            scored += (s.score[0] > 0) as u32;
        }
        assert!(scored <= 2, "{difficulty:?}: {scored} of 20");
    }
}

#[test]
fn a_raider_who_breaks_out_throws_the_men_in_his_way_furthest() {
    let (mut front, mut rest) = (vec![], vec![]);
    for seed in 0..100 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        while s.phase != Phase::Over {
            let was = s.p;
            let events = run(&mut s, &ROBOTS, 1);
            if s.phase != Phase::Raid || !has(&events, EventKind::BreakFree) {
                continue;
            }
            let r = was[s.raider as usize];
            let ahead = |i: usize| (was[i].pos - r.pos).norm_or(V2::ZERO).dot(r.wish.norm_or(v2(-1.0, 0.0)));
            let mut near: Vec<usize> = s.defenders().filter(|&i| matches!(s.p[i].act, Act::Stagger | Act::Rise) && s.p[i].act_t == 0.0).collect();
            near.sort_by(|&a, &b| ahead(b).total_cmp(&ahead(a)));
            for (k, &i) in near.iter().enumerate() {
                if k < 2 && ahead(i) > 0.0 { &mut front } else { &mut rest }.push(s.p[i].vel.len());
            }
        }
    }
    let usual = |l: &mut Vec<f32>| {
        l.sort_by(f32::total_cmp);
        l[l.len() / 2]
    };
    let (front, rest) = (usual(&mut front), usual(&mut rest));
    assert!(front > 1.6 * rest, "{front} m/s against {rest}");
}

#[test]
fn a_raider_home_with_points_eases_up_and_meets_a_team_mate() {
    let (mut won, mut met, mut smooth, mut fast) = (0, 0, 0, 0);
    let (mut mate_pace, mut crowded) = (0.0f32, 0);
    for seed in 0..120 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase != Phase::Result || s.outcome != Outcome::Escape || s.dug_out {
                continue;
            }
            let pace = s.r().vel.len();
            let (mut hardest, mut facing, mut was, mut elbow) = (0.0f32, false, pace, f32::MAX);
            while s.phase == Phase::Result {
                s.step(&ROBOTS);
                let brake = (was - s.r().vel.len()) / (TICK * s.pace);
                hardest = hardest.max(brake);
                was = s.r().vel.len();
                let Ok(i) = usize::try_from(s.greets) else { continue };
                assert!(s.p[i].on_mat && i != s.raider as usize && s.p[i].side == s.raiding);
                let gap = s.p[i].pos - s.r().pos;
                let way = gap.norm_or(V2::ZERO);
                facing |= (gap.len() - 0.9).abs() < 0.1 && s.r().facing().dot(way) > 0.9 && s.p[i].facing().dot(-way) > 0.9;
                mate_pace = mate_pace.max(s.p[i].vel.len());
                for j in (0..PLAYERS).filter(|&j| j != i && j != s.raider as usize && s.p[j].side == s.raiding && s.p[j].on_mat) {
                    elbow = elbow.min((s.p[j].pos - s.p[i].pos).len());
                }
            }
            won += 1;
            met += facing as i32;
            crowded += (elbow < 0.6) as i32;
            if pace > 4.5 {
                fast += 1;
                smooth += (hardest < 10.5) as i32;
            }
        }
    }
    assert!(won > 500 && met * 10 > won * 8, "{met} of {won} met");
    assert!(smooth * 10 > fast * 9, "{smooth} of {fast} slowed gently");
    assert!(mate_pace < 5.0 && crowded * 200 < won, "{mate_pace} m/s, {crowded} of {won} crowded");
}

#[test]
fn a_raider_who_breaks_free_drives_off_and_is_dived_after() {
    let (mut breaks, mut chased, mut caught, mut stalled) = (0, 0, 0, 0);
    for seed in 0..250 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        while s.phase != Phase::Over {
            if !has(&run(&mut s, &ROBOTS, 1), EventKind::BreakFree) {
                continue;
            }
            let (mut dived, mut held, mut slowest) = (false, false, f32::MAX);
            let since = s.tick;
            for _ in 0..45 {
                s.step(&ROBOTS);
                if s.phase != Phase::Raid {
                    break;
                }
                dived |= s.defenders().any(|i| s.p[i].act == Act::Tackle);
                held |= s.r().act == Act::Struggle;
                if s.r().act == Act::Burst {
                    slowest = slowest.min(s.r().vel.len());
                }
            }
            if s.tick - since < 25 {
                continue;
            }
            breaks += 1;
            chased += dived as i32;
            caught += held as i32;
            stalled += (slowest < 0.3) as i32;
        }
    }
    assert!(breaks > 20 && chased * 4 > breaks * 3, "{chased} of {breaks} chased");
    assert!(caught * 5 < breaks && stalled * 10 < breaks, "{caught} caught, {stalled} stood still, of {breaks}");
}

#[test]
fn nobody_dives_at_empty_mat() {
    let (mut dives, mut away, mut wasted) = (0, 0, 0);
    for seed in 0..60 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        let mut was = s.p.map(|p| p.act);
        let mut nearest = [None::<f32>; PLAYERS];
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            let r = *s.r();
            let evades = matches!(r.act, Act::Dodge | Act::Leap | Act::Struggle);
            for i in s.defenders() {
                let p = s.p[i];
                let gap = r.pos - p.pos;
                if p.act == Act::Tackle && was[i] == Act::Windup && !p.bit && !evades {
                    dives += 1;
                    away += (p.dir.dot(gap) < 0.0) as i32;
                    nearest[i] = Some(gap.len());
                }
                let Some(near) = nearest[i] else { continue };
                nearest[i] = if evades { None } else { Some(near.min(gap.len())) };
                if p.act != Act::Tackle {
                    wasted += nearest[i].is_some_and(|near| p.act == Act::Whiff && near > 1.3) as i32;
                    nearest[i] = None;
                }
            }
            was = s.p.map(|p| p.act);
        }
    }
    assert!(dives > 500 && away * 200 < dives, "{away} of {dives} dived away from him");
    assert!(wasted * 5 < dives, "{wasted} of {dives} never came near him");
}

#[test]
fn a_held_raider_who_loses_was_seen_to_be_losing() {
    let at = view::HEAD.iter().position(|&n| n == "chance").unwrap();
    let (mut lost, mut surprises) = (0, 0);
    for seed in 0..150 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        let mut out = [0.0; VIEW_LEN];
        while s.phase != Phase::Over {
            view::write(&s, &mut out);
            let (held, bar) = (s.r().act == Act::Struggle, out[at]);
            s.step(&ROBOTS);
            if held && s.phase == Phase::Result && s.phase_t < TICK && matches!(s.outcome, Outcome::Caught | Outcome::Out) {
                lost += 1;
                surprises += (bar > 0.3) as i32;
            }
        }
    }
    assert!(lost > 500 && surprises * 200 < lost, "{surprises} of {lost}");
}

#[test]
fn nobody_stands_beside_a_hold_he_could_join() {
    let (mut holds, mut idle) = (0, 0);
    for seed in 0..300 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        let mut waits = [0; PLAYERS];
        while s.phase != Phase::Over {
            run(&mut s, &ROBOTS, 1);
            if s.phase != Phase::Raid || s.r().act != Act::Struggle {
                let longest = waits.into_iter().max().unwrap_or(0);
                holds += (waits != [0; PLAYERS]) as u32;
                idle += (longest > 42) as u32;
                waits = [0; PLAYERS];
                continue;
            }
            let held = s.defenders().filter(|&i| s.p[i].act == Act::Hold).count();
            for i in s.defenders().filter(|_| held < 3) {
                waits[i] += (s.p[i].act == Act::Move && (s.p[i].pos - s.r().pos).len() < 1.9) as u32;
            }
        }
    }
    assert!(holds > 300 && idle * 10 < holds, "{idle} of {holds}");
}

#[test]
fn men_who_bring_a_raider_down_are_up_in_time_to_cheer() {
    let (mut men, mut cheered) = (0, 0);
    for seed in 0..60 {
        let mut s = Sim::new(Config { difficulty: Difficulty::First, skill: Skill::Basher, ..config(seed, Mode::Match, 7) });
        let mut on = [None; PLAYERS];
        while s.phase != Phase::Over {
            let before = s.phase;
            run(&mut s, &ROBOTS, 1);
            if s.phase == Phase::Result && s.outcome == Outcome::Caught {
                for i in s.defenders() {
                    if before == Phase::Raid && s.p[i].act == Act::Hold {
                        on[i] = Some(0);
                    }
                    on[i] = on[i].map(|t| t + (s.p[i].act == Act::Celebrate) as u32);
                }
            } else {
                for t in on.iter_mut().filter_map(Option::take) {
                    men += 1;
                    cheered += (t > 18) as u32;
                }
            }
        }
    }
    assert!(men > 100 && cheered * 20 > men * 19, "{cheered} of {men}");
}

#[test]
fn nobody_backs_away_from_a_man_who_is_caught() {
    let mut caught = 0;
    for seed in 0..60 {
        let mut s = Sim::new(config(seed, Mode::Match, 7));
        while s.phase != Phase::Over {
            s.step(&ROBOTS);
            if s.phase == Phase::Raid && s.r().act == Act::Struggle && s.held_t > 0.1 {
                caught += 1;
                assert!(s.defenders().all(|i| s.p[i].brain.plan != Plan::Recoil), "seed {seed} tick {}", s.tick);
            }
        }
    }
    assert!(caught > 2000, "{caught}");
}
