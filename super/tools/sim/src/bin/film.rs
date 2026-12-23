//! film [seed] [difficulty] [skill] [every-ticks] [mode: svg|text] — a raid from above, as a contact sheet or a log.
use std::env::args;
use std::fmt::Write;
use super_sim::kinds::*;
use super_sim::math::V2;
use super_sim::tune::{T, TICK};
use super_sim::world::{Player, Sim};
use super_sim_tools::human::{Human, Style};
use super_sim_tools::{NOBODY, named, raid};

const S: f32 = 30.0;
const W: f32 = 9.2 * S;
const H: f32 = 10.6 * S;

fn at(p: V2) -> (f32, f32) {
    ((p.x + 1.9) * S, (p.z + 5.3) * S)
}

fn colour(p: &Player) -> &'static str {
    match p.act {
        Act::Windup => "#ff9d00",
        Act::Tackle => "#ff2020",
        Act::Hold => "#c0007a",
        Act::Whiff | Act::Stagger => "#8a6d3b",
        Act::Dodge if !p.raider => "#5bd1a0",
        Act::Blown | Act::Down | Act::Rise | Act::Dejected => "#555",
        Act::Strike if p.live => "#fff",
        Act::Charge => "#b48bff",
        Act::Dodge | Act::Leap | Act::Slide => "#6ff",
        Act::Pinned => "#f0f",
        _ if p.raider => "#4aa8ff",
        _ => "#d8c94a",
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
    let (x, y) = (
        (k % columns) as f32 * (W + 8.0),
        (k / columns) as f32 * (H + 34.0),
    );
    let _ = write!(
        o,
        "<g transform='translate({x:.0} {y:.0})'><rect width='{W}' height='{H}' fill='#1d2733'/>"
    );
    let hw = T.court.half_width;
    for (a, c) in [
        (0.0, "#fff"),
        (T.court.baulk, "#567"),
        (T.court.bonus, "#765"),
        (T.court.half_length, "#fff"),
    ] {
        line(o, V2 { x: a, z: -hw }, V2 { x: a, z: hw }, c, 1.5);
    }
    for z in [-hw, -4.0, 4.0, hw] {
        line(o, V2 { x: -1.9, z }, V2 { x: 6.5, z }, "#556", 1.0);
    }
    let r = s.r();
    for side in [-T.sight, T.sight] {
        line(
            o,
            r.pos,
            r.pos + V2::from_yaw(r.yaw + side) * 3.0,
            "#ffffff28",
            1.0,
        );
    }
    for i in 0..14 {
        let p = &s.p[i];
        if !p.on_mat || !p.raider && p.side == s.raiding {
            continue;
        }
        for pair in trail.windows(2) {
            line(
                o,
                pair[0][i],
                pair[1][i],
                if p.raider { "#4aa8ff88" } else { "#ffffff33" },
                2.0,
            );
        }
        let (cx, cy) = at(p.pos);
        let _ = write!(
            o,
            "<circle cx='{cx:.1}' cy='{cy:.1}' r='{:.1}' fill='{}'/>",
            0.34 * S,
            colour(p)
        );
        if p.intent > 0.02 {
            let _ = write!(
                o,
                "<circle cx='{cx:.1}' cy='{cy:.1}' r='{:.1}' fill='none' stroke='#f40' stroke-opacity='{:.2}' stroke-width='3'/>",
                0.45 * S,
                p.intent
            );
        }
        line(o, p.pos, p.pos + p.facing() * 0.6, "#000", 3.0);
        if matches!(p.act, Act::Windup) {
            let _ = write!(
                o,
                "<text x='{cx:.0}' y='{:.0}' fill='#ff9d00' font-size='12'>{}</text>",
                cy - 16.0,
                p.tackle.name()
            );
        }
        if !p.raider && !p.spent {
            let _ = write!(
                o,
                "<text x='{:.0}' y='{:.0}' fill='#9ab' font-size='9'>{}</text>",
                cx - 12.0,
                cy + 22.0,
                p.temper.name()
            );
        }
    }
    if s.threat != V2::ZERO {
        line(
            o,
            r.pos + s.threat * 0.6,
            r.pos + s.threat * 1.2,
            "#f0f",
            4.0,
        );
    }
    let _ = write!(
        o,
        "<text x='4' y='13' fill='#fff' font-size='12'>{:.2}s {} tags {} breath {:.0} danger {:.2} flow {:.2} grip {:.2} m {:.2}</text><text x='4' y='{:.0}' fill='#fd8' font-size='11'>{notes}</text></g>",
        s.tick as f32 * TICK - T.intro,
        r.act.name(),
        s.tags,
        s.breath,
        s.danger,
        s.flow,
        s.grip,
        s.meter[0],
        H + 14.0
    );
}

fn main() {
    let a: Vec<String> = args().collect();
    let get = |i: usize, or: &str| a.get(i).cloned().unwrap_or(or.into());
    let seed = get(1, "1").parse().unwrap_or(1);
    let level = named(Difficulty::ALL, Difficulty::NAMES, &get(2, "normal")).expect("difficulty");
    let who = get(3, "expert");
    let style = named(Style::ALL, Style::NAMES, &who);
    let skill = named(Skill::ALL, Skill::NAMES, &who).unwrap_or(Skill::Expert);
    let mut hands = style.map(|k| Human::new(k, seed / 7));
    let every: u32 = get(4, "15").parse().unwrap_or(15);
    let text = get(5, "svg") == "text";
    let mut s = raid(seed, level, skill, 7);
    let mut o = String::new();
    let mut trail: Vec<[V2; 14]> = vec![];
    let mut notes = String::new();
    let mut k = 0;
    let mut tail = 0;
    while tail < 20 {
        let mut inputs = NOBODY;
        if let Some(h) = &mut hands {
            let (who, input) = h.play(&s, 0);
            inputs[who] = Some(input);
        }
        s.step(&inputs);
        if s.phase == Phase::Result {
            tail += 1;
        }
        for e in &s.events[..s.event_count] {
            let who = if e.actor < 0 {
                ""
            } else {
                s.p[e.actor as usize].temper.name()
            };
            let extra = match e.kind {
                EventKind::Telegraph | EventKind::Grab | EventKind::TackleMiss => e.tackle.name(),
                EventKind::Tag => e.limb.name(),
                EventKind::RaidEnd => e.outcome.name(),
                EventKind::Land => continue,
                _ => "",
            };
            let who = if e.actor == s.raider as i8 { "" } else { who };
            if text {
                println!(
                    "{:6.2}  {:<14}{:<9}{:<10} pow {:.2} n {}  at {:.1},{:.1}",
                    s.tick as f32 * TICK - T.intro,
                    e.kind.name(),
                    who,
                    extra,
                    e.power,
                    e.count,
                    e.pos.x,
                    e.pos.z
                );
            }
            let _ = write!(
                notes,
                "{}{}{} ",
                e.kind.name(),
                if who.is_empty() { "" } else { ":" },
                who
            );
        }
        trail.push(std::array::from_fn(|i| s.p[i].pos));
        if s.phase != Phase::Intro && (s.tick.is_multiple_of(every) || tail == 19) {
            let from = trail.len().saturating_sub(every as usize + 1);
            frame(&mut o, &s, &trail[from..], &notes, k, 6);
            notes.clear();
            k += 1;
        }
    }
    if !text {
        let (w, h) = (6.0 * (W + 8.0), k.div_ceil(6) as f32 * (H + 34.0));
        println!(
            "<svg xmlns='http://www.w3.org/2000/svg' width='{w:.0}' height='{h:.0}' font-family='sans-serif'><rect width='100%' height='100%' fill='#0c1016'/>{o}</svg>"
        );
    }
}
