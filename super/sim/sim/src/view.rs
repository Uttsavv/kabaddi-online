//! Flat f32 picture of the world, in court space, that the browser reads straight out of memory.
use crate::kinds::*;
use crate::math::*;
use crate::tune::T;
use crate::world::*;

macro_rules! fields {
    ($konst:ident, $len:ident, $fill:ident($s:ident: $t:ty $(, $extra:ident: $et:ty)*) { $($name:literal => $value:expr,)* }) => {
        pub const $konst: &[&str] = &[$($name),*];
        pub const $len: usize = $konst.len();
        fn $fill(out: &mut [f32], $s: $t $(, $extra: $et)*) {
            let values: [f32; $len] = [$(($value) as f32),*];
            out[..$len].copy_from_slice(&values);
        }
    };
}

#[derive(Clone, Copy)]
struct Frame {
    m: f32,
    turn: f32,
}

fn flag(b: bool) -> u8 {
    b as u8
}

fields!(HEAD, HEAD_LEN, head(out_w: &Sim, f: Frame) {
    "tick" => out_w.tick,
    "time" => out_w.time,
    "flow" => out_w.flow,
    "phase" => out_w.phase as u8,
    "raidingSide" => out_w.raiding,
    "breath" => out_w.breath / T.breath,
    "play" => out_w.squad.play as u8,
    "bonusOn" => flag(out_w.bonus_open && !out_w.bonus && out_w.tags == 0),
    "superTackleOn" => flag(out_w.super_on()),
    "doOrDie" => flag(out_w.do_or_die),
    "danger" => out_w.danger,
    "threatX" => out_w.threat.x * f.m,
    "threatZ" => out_w.threat.z * f.m,
    "crossedBaulk" => flag(out_w.baulk),
    "bonusTaken" => flag(out_w.bonus),
    "tags" => out_w.tags,
    "struggle" => if out_w.r().act == Act::Struggle { 1.0 - sat(out_w.grip) } else { 0.0 },
    "score0" => out_w.score[0],
    "score1" => out_w.score[1],
    "raider" => out_w.raider,
    "raidNumber" => out_w.raid_no,
    "raids" => out_w.raids(),
    "holders" => out_w.holders() as u8,
    "lobbiesOpen" => flag(out_w.lobbies),
    "lean" => sat(out_w.r().lean),
    "mark" => out_w.mark_now(),
    "tackler" => out_w.incoming(1.2).map_or(NOBODY, |t| t.from as i8),
    "stake" => out_w.stake(),
    "mat0" => out_w.mat(0),
    "mat1" => out_w.mat(1),
    "empties0" => out_w.empties[0],
    "empties1" => out_w.empties[1],
    "lesson" => out_w.lesson as u8,
    "heading" => f.m,
    "clock" => out_w.clock,
    "half" => out_w.half_no,
    "interval" => flag(out_w.interval),
    "extra" => out_w.extra,
    "style" => out_w.pilot.style as u8,
    "fire0" => out_w.fire[0],
    "fire1" => out_w.fire[1],
});

fields!(PLAYER, PLAYER_LEN, player(p: &Player, f: Frame, open: f32, hold: f32, awake: f32, weary: f32) {
    "id" => p.id,
    "side" => p.side,
    "slot" => p.slot,
    "role" => p.role as u8,
    "link" => p.link,
    "raider" => flag(p.raider),
    "human" => flag(p.human),
    "onMat" => flag(p.on_mat),
    "x" => p.pos.x * f.m,
    "y" => p.y,
    "z" => p.pos.z * f.m,
    "vx" => p.vel.x * f.m,
    "vz" => p.vel.z * f.m,
    "yaw" => wrap(p.yaw + f.turn),
    "act" => p.act as u8,
    "actTime" => p.act_t,
    "actSpan" => p.act_span,
    "actHit" => p.act_hit,
    "dirX" => p.dir.x * f.m,
    "dirZ" => p.dir.z * f.m,
    "target" => p.target,
    "limb" => p.limb as u8,
    "tackle" => p.tackle as u8,
    "aura" => p.aura,
    "intent" => p.intent,
    "stamina" => p.stamina,
    "touched" => flag(p.touched),
    "spent" => flag(p.spent),
    "baiting" => flag(p.baiting),
    "open" => open,
    "hold" => hold,
    "burst" => sat(p.burst_t / T.burst.span),
    "winded" => sat(p.open_t / T.burst_open),
    "awake" => awake,
    "weary" => weary,
});

fields!(EVENT, EVENT_LEN, event(e: &Event, f: Frame) {
    "kind" => e.kind as u8,
    "actor" => e.actor,
    "target" => e.target,
    "limb" => e.limb as u8,
    "tackle" => e.tackle as u8,
    "result" => e.outcome as u8,
    "play" => e.play as u8,
    "power" => e.power,
    "count" => e.count,
    "x" => e.pos.x * f.m,
    "y" => e.y,
    "z" => e.pos.z * f.m,
    "dirX" => e.dir.x * f.m,
    "dirZ" => e.dir.z * f.m,
    "side" => e.side,
    "superRaid" => flag(e.super_raid),
    "superTackle" => flag(e.super_tackle),
});

pub const PLAYERS_AT: usize = HEAD_LEN;
pub const EVENTS_AT: usize = PLAYERS_AT + PLAYER_LEN * PLAYERS;
pub const VIEW_LEN: usize = EVENTS_AT + 1 + EVENT_LEN * MAX_EVENTS;

/// The simulation always raids toward +x; a raid the other way is shown turned half way round, which keeps left and right true.
pub fn write(s: &Sim, out: &mut [f32; VIEW_LEN]) {
    let f = if s.mirrored() { Frame { m: -1.0, turn: PI } } else { Frame { m: 1.0, turn: 0.0 } };
    head(out, s, f);
    for (i, p) in s.p.iter().enumerate() {
        let live = s.phase == Phase::Raid && p.side != s.raiding;
        let (awake, weary) = if s.awake == i as i8 { (s.awake_t / T.awake, s.weary_t / T.weary) } else { (0.0, 0.0) };
        let (open, hold) = if live { (s.opening(i), s.hold_odds(i)) } else { (0.0, 0.0) };
        player(&mut out[PLAYERS_AT + i * PLAYER_LEN..], p, f, open, hold, awake, weary);
    }
    out[EVENTS_AT] = s.event_count as f32;
    for (i, e) in s.events[..s.event_count].iter().enumerate() {
        event(&mut out[EVENTS_AT + 1 + i * EVENT_LEN..], e, f);
    }
}
