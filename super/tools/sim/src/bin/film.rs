//! film <seed> [difficulty] [player] [every-ticks] [men] — a raid from above as a contact sheet, svg on stdout.
use std::env::args;
use std::fmt::Write;
use super_sim::kinds::*;
use super_sim::math::V2;
use super_sim::tune::{T, TICK};
use super_sim::world::{Player, Sim};
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{NOBODY, named, raid};

const S: f32 = 26.0;
const H: f32 = 13.0 * S;

/// Up the page is up the court, as the broadcast camera behind the raider sees it, with +z on the right.
fn at(p: V2) -> (f32, f32) {
    ((p.z + 6.5) * S, H - (p.x + 1.2) * S)
}

fn colour(p: &Player) -> &'static str {
    match p.act {
        Act::Windup => "#ff9d00",
        Act::Tackle => "#ff2020",
        Act::Hold => "#c0007a",
        Act::Whiff => "#8a6d3b",
        Act::Stagger => "#b6ff5c",
        Act::Dodge if !p.raider => "#5bd1a0",
        Act::Down | Act::Rise | Act::Touched | Act::Dejected => "#555",
        Act::Strike | Act::Feint => "#fff",
        Act::Dodge | Act::Leap | Act::Slide => "#6ff",
        Act::Pinned | Act::Struggle => "#f0f",
        _ if p.raider => "#4aa8ff",
        _ if p.baiting => "#ffe94a",
        _ => "#d0b04a",
    }
}

fn line(o: &mut String, a: V2, b: V2, c: &str, w: f32) {
    let ((x1, y1), (x2, y2)) = (at(a), at(b));
    let _ = write!(
        o,
        "<line x1='{x1:.1}' y1='{y1:.1}' x2='{x2:.1}' y2='{y2:.1}' stroke='{c}' stroke-width='{w}'/>"
    );
}

fn frame(o: &mut String, s: &Sim, trail: &[[V2; 14]], notes: &str, k: usize, columns: usize) {
    let (w, h) = (13.0 * S, 9.6 * S);
    let (x, y) = (
        (k % columns) as f32 * (w + 8.0),
        (k / columns) as f32 * (h + 30.0),
    );
    let _ = write!(
        o,
        "<g transform='translate({x:.0} {y:.0})'><g transform='translate(0 {:.0})'><rect y='{:.0}' width='{w}' height='{h}' fill='#1d2733'/>",
        h - H,
        H - h
    );
    let hw = T.court.half_width;
    for (a, c) in [
        (0.0, "#fff"),
        (T.court.baulk, "#567"),
        (T.court.bonus, "#a75"),
        (T.court.half_length, "#fff"),
    ] {
        line(o, V2 { x: a, z: -hw }, V2 { x: a, z: hw }, c, 1.5);
    }
    for z in [-hw, T.court.lobby - hw, hw - T.court.lobby, hw] {
        line(o, V2 { x: -1.2, z }, V2 { x: 8.0, z }, "#667", 1.0);
    }
    for p in &s.p {
        if !p.on_mat || !p.raider && p.side == s.raiding {
            continue;
        }
        let i = p.id as usize;
        for pair in trail.windows(2) {
            line(
                o,
                pair[0][i],
                pair[1][i],
                if p.raider { "#4aa8ff88" } else { "#ffffff33" },
                2.0,
            );
        }
        if p.link > p.id as i8 {
            line(o, p.pos, s.p[p.link as usize].pos, "#ffd9a0", 3.0);
        }
        let (cx, cy) = at(p.pos);
        let _ = write!(
            o,
            "<circle cx='{cx:.1}' cy='{cy:.1}' r='{:.1}' fill='{}'/>",
            0.3 * S,
            colour(p)
        );
        line(o, p.pos, p.pos + p.facing() * 0.55, "#000", 3.0);
        if !p.raider && !p.spent {
            let _ = write!(
                o,
                "<text x='{cx:.0}' y='{:.0}' fill='#9ab' font-size='8' text-anchor='middle'>{}</text>",
                cy - 10.0,
                p.role.name()
            );
        }
    }
    let r = s.r();
    let _ = write!(
        o,
        "</g><text x='4' y='11' fill='#fff' font-size='11'>{:.1}s {} {} stake {} breath {:.0} danger {:.2}</text><text x='4' y='{:.0}' fill='#fd8' font-size='10'>{notes}</text></g>",
        s.tick as f32 * TICK - T.intro,
        r.act.name(),
        s.squad.play.name(),
        s.stake(),
        s.breath,
        s.danger,
        h + 12.0
    );
}

fn main() {
    let a: Vec<String> = args().collect();
    let get = |i: usize, or: &str| a.get(i).cloned().unwrap_or(or.into());
    let seed = get(1, "1").parse().unwrap_or(1);
    let level = named(Difficulty::ALL, Difficulty::NAMES, &get(2, "normal")).expect("difficulty");
    let mut hands = named(Style::ALL, Style::NAMES, &get(3, "robot")).map(|k| Human::new(k, seed));
    let every: u32 = get(4, "20").parse().unwrap_or(20);
    let mut s = raid(seed, level, get(5, "7").parse().unwrap_or(7));
    let (mut o, mut trail, mut notes, mut k, mut tail) =
        (String::new(), vec![], String::new(), 0, 0);
    let columns = 6;
    while tail < 24 {
        let mut inputs = NOBODY;
        if let Some(h) = &mut hands {
            inputs[s.raider as usize] = Some(h.play(&s));
        }
        s.step(&inputs);
        tail += (s.phase == Phase::Result) as u32;
        for e in &s.events[..s.event_count] {
            let what = match e.kind {
                EventKind::Land | EventKind::CrossedMidline => continue,
                EventKind::Telegraph | EventKind::Grab | EventKind::TackleMiss => e.tackle.name(),
                EventKind::RaidEnd => e.outcome.name(),
                EventKind::Play => e.play.name(),
                _ => "",
            };
            let _ = write!(notes, "{} {what}; ", e.kind.name());
        }
        trail.push(std::array::from_fn(|i| s.p[i].pos));
        if s.phase != Phase::Intro && s.tick.is_multiple_of(every) {
            frame(&mut o, &s, &trail, &notes, k, columns);
            trail.drain(..trail.len() - 1);
            notes.clear();
            k += 1;
        }
    }
    let rows = k.div_ceil(columns) as f32;
    println!(
        "<svg xmlns='http://www.w3.org/2000/svg' width='{:.0}' height='{:.0}' font-family='sans-serif'><rect width='100%' height='100%' fill='#0c1016'/>{o}</svg>",
        columns as f32 * (13.0 * S + 8.0),
        rows * (9.6 * S + 30.0)
    );
}
