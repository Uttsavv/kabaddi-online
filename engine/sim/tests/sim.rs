use kabaddi_sim::{codec, tuning as t, view, *};

const IDLE: [Input; SEATS] = [Input { stick: V::new(0.0, 0.0), press: 0, aim: -1 }; SEATS];
fn robots(seed: u32) -> Match {
    Match::new(Config { seed, per_half: 3, level: [3, 3], ..Default::default() }, &[])
}
fn until(m: &mut Match, inputs: &[Input; SEATS], mut what: impl FnMut(&Match) -> bool) {
    for _ in 0..60 * 60 * 20 {
        if what(m) {
            return;
        }
        m.step(inputs, true);
    }
    panic!("never happened");
}
/// A raid with a person raiding for team 0 against robots who never tackle.
fn practice() -> Match {
    let mut m = Match::new(Config { drill: Drill::Raid, level: [0, 0], ..Default::default() }, &[Seat { id: 0, team: 0, slot: 3 }]);
    until(&mut m, &IDLE, |m| m.phase == Phase::Raid);
    m
}

#[test]
fn whole_matches_stay_legal() {
    for seed in 0..60 {
        let mut m = robots(seed);
        until(&mut m, &IDLE, |m| {
            for p in &m.players {
                assert!(p.pos.x.abs() < 9.0 && p.pos.z.abs() < 6.5, "seed {seed}: player {} left the hall", p.id);
            }
            assert!(m.count(0) > 0 && m.count(1) > 0, "a side with nobody on court");
            m.phase == Phase::Over
        });
        let tally = |i: usize| m.stats[i].touch + m.stats[i].bonus + m.stats[i].all_out * 2;
        assert!(m.score[0] >= tally(0) && m.score[1] >= tally(1));
    }
}

#[test]
fn same_seed_same_match() {
    let (mut a, mut b) = (robots(9), robots(9));
    for _ in 0..12_000 {
        a.step(&IDLE, true);
        b.step(&IDLE, true);
    }
    assert_eq!(codec::encode(&a), codec::encode(&b));
}

#[test]
fn snapshot_round_trips_and_resumes() {
    let mut m = robots(4);
    let mut copy = Match::new(m.cfg, &[]);
    for i in 0..8000 {
        m.step(&IDLE, true);
        if i % 97 == 0 {
            let bytes = codec::encode(&m);
            assert!(bytes.len() < 900, "{} bytes", bytes.len());
            assert!(codec::decode(&mut copy, &bytes));
            assert_eq!(codec::encode(&copy), bytes);
        }
    }
}

#[test]
fn hostile_packets_change_nothing() {
    let mut m = robots(1);
    until(&mut m, &IDLE, |m| m.phase == Phase::Raid);
    let good = codec::encode(&m);
    let before = codec::encode(&m);
    for cut in 0..good.len() {
        assert!(!codec::decode(&mut m, &good[..cut]));
    }
    let mut seed = 7u32;
    for _ in 0..3000 {
        let mut bad = good.clone();
        for _ in 0..8 {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let i = seed as usize % bad.len();
            bad[i] = (seed >> 13) as u8;
        }
        let mut c = m.clone();
        if codec::decode(&mut c, &bad) {
            for _ in 0..30 {
                c.step(&IDLE, false);
            }
            view::fill(&c, &mut Vec::new());
        }
    }
    assert_eq!(codec::encode(&m), before);
}

#[test]
fn touch_and_get_home_scores_and_sends_him_out() {
    let mut m = practice();
    let mut i = IDLE;
    i[0].stick = V::new(1.0, 0.0);
    for _ in 0..60 * 20 {
        i[0].press = if m.tick.is_multiple_of(30) { btn::A } else { 0 };
        m.step(&i, true);
        if !m.touches.is_empty() {
            break;
        }
    }
    assert!(!m.touches.is_empty(), "walking in and tagging should touch somebody");
    let who = m.touches[0] as usize;
    i[0] = Input { stick: V::new(-1.0, 0.0), press: 0, aim: -1 };
    until(&mut m, &i, |m| m.phase == Phase::Result);
    assert_eq!(m.res.how, How::Home);
    assert!(m.score[0] >= 1 && m.players[who].out);
}

#[test]
fn raider_cannot_go_home_before_the_baulk_line() {
    let mut m = practice();
    let mut i = IDLE;
    i[0].stick = V::new(-1.0, 0.0);
    for _ in 0..300 {
        m.step(&i, true);
    }
    assert_eq!(m.phase, Phase::Raid);
    assert!(m.raider().unwrap().pos.x > 0.3);
}

#[test]
fn time_runs_out_on_a_raider_who_stays() {
    let mut m = practice();
    until(&mut m, &IDLE, |m| m.phase == Phase::Result);
    assert_eq!((m.res.how, m.score), (How::Time, [0, 1]));
}

#[test]
fn stick_and_mash_are_capped() {
    let mut m = practice();
    let mut i = IDLE;
    i[0].stick = V::new(900.0, 0.0);
    for _ in 0..40 {
        m.step(&i, true);
    }
    assert!(m.raider().unwrap().vel.len() < 4.6, "a huge stick must not mean a huge speed");
    let r = m.raider as usize;
    m.players[r].set(St::Held, Kind::Ankle);
    m.players[7].set(St::Hold, Kind::Ankle);
    let rise = |every: u32| {
        let mut c = m.clone();
        let mut i = IDLE;
        for n in 0..60 {
            i[0].press = if n % every == 0 { btn::A } else { 0 };
            c.step(&i, false);
        }
        c.tug
    };
    assert_eq!(rise(1), rise(t::MASH_GAP), "a macro must not beat a quick thumb");
}

#[test]
fn people_can_leave_and_robots_carry_on() {
    let seats = [Seat { id: 0, team: 0, slot: 3 }, Seat { id: 1, team: 1, slot: 2 }];
    let mut m = Match::new(Config { per_half: 2, ..Default::default() }, &seats);
    until(&mut m, &IDLE, |m| m.phase == Phase::Raid);
    assert!(m.seat_player(0).is_some() && m.seat_player(1).is_some());
    m.set_seats(&[]);
    assert!(m.players.iter().all(Player::robot));
    until(&mut m, &IDLE, |m| m.phase == Phase::Over);
}

/// Real Pro Kabaddi raids mostly end empty or with a point, and the defence wins about a quarter.
#[test]
fn robots_play_like_real_teams() {
    let (mut raids, mut won, mut tackled, mut empty, mut secs) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for seed in 0..80 {
        let mut m = Match::new(Config { seed: seed * 31 + 5, level: [2, 2], ..Default::default() }, &[]);
        let mut last = 0;
        until(&mut m, &IDLE, |m| {
            if m.event_id != last && m.events.iter().any(|e| e.id > last && e.kind == Ev::Result) {
                raids += 1.0;
                secs += 30.0 - m.left;
                match m.res.how {
                    How::Home => won += 1.0,
                    How::Empty => empty += 1.0,
                    _ => tackled += 1.0,
                }
            }
            last = m.event_id;
            m.phase == Phase::Over
        });
    }
    let share = |v: f32| v / raids;
    assert!((0.28..0.52).contains(&share(won)), "successful {}", share(won));
    assert!((0.18..0.40).contains(&share(tackled)), "tackled {}", share(tackled));
    assert!((0.15..0.45).contains(&share(empty)), "empty {}", share(empty));
    assert!((8.0..20.0).contains(&(secs / raids)), "{} s a raid", secs / raids);
}
