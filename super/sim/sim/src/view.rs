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
    "meter" => out_w.meter[out_w.raiding as usize],
    "danger" => out_w.danger,
    "threatX" => out_w.threat.x * f.m,
    "threatZ" => out_w.threat.z * f.m,
    "crossedBaulk" => flag(out_w.baulk),
    "bonusTaken" => flag(out_w.bonus),
    "tags" => out_w.tags,
    "chain" => out_w.chain,
    "struggle" => if out_w.r().act == Act::Struggle { 1.0 - sat(out_w.grip) } else { 0.0 },
    "score0" => out_w.score[0],
    "score1" => out_w.score[1],
    "raider" => out_w.raider,
    "raidNumber" => out_w.raid_no,
    "holders" => out_w.holders() as u8,
    "doOrDie" => flag(out_w.do_or_die),
    "lobbiesOpen" => flag(out_w.lobbies),
    "lastStand" => flag(out_w.last_stand()),
    "phantom" => flag(out_w.phantom > 0),
    "zone" => out_w.zone as f32 / T.zone_ticks as f32,
    "opening" => out_w.opening as f32 / T.opening_ticks as f32,
    "broke" => out_w.broke as f32 / T.broke_ticks as f32,
    "still" => flag(out_w.slow > 0 && out_w.phase == Phase::Raid),
    "reads" => out_w.reads,
    "meter0" => out_w.meter[0],
    "meter1" => out_w.meter[1],
    "lean" => sat(out_w.r().lean),
    "rally" => out_w.rally_t / T.rally_time,
    "raids" => out_w.raids(),
    "heave" => if out_w.r().act == Act::Struggle { sat(out_w.heave_t / T.heave_period) } else { 0.0 },
    "low" => out_w.low,
    "open" => out_w.raider_open(),
    "guard" => out_w.squad.guard as u8,
    "mark" => out_w.mark,
    "greets" => out_w.greets,
    "chance" => if out_w.r().act == Act::Struggle { out_w.chance() } else { 0.0 },
    "owes" => flag(out_w.owes()),
    "hitIn" => out_w.warning().map_or(-1.0, |w| w.eta),
    "hitBy" => out_w.warning().map_or(NOBODY, |w| w.from as i8),
    "hitClean" => flag(out_w.warning().is_some_and(|w| w.clean)),
    "hitBeat" => flag(out_w.warning().is_some_and(|w| w.beat)),
    "dodgeX" => out_w.dodge_way().x * f.m,
    "dodgeZ" => out_w.dodge_way().z * f.m,
});

fields!(PLAYER, PLAYER_LEN, player(p: &Player, mate: i8, f: Frame) {
    "id" => p.id,
    "side" => p.side,
    "slot" => p.slot,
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
    "charge" => p.charge,
    "aura" => p.aura,
    "awake" => flag(p.awake_t > 0.0),
    "intent" => p.intent,
    "stamina" => p.stamina,
    "poise" => p.poise,
    "set" => flag(p.set()),
    "evade" => p.evade as u8,
    "temper" => p.temper as u8,
    "touched" => flag(p.touched),
    "bit" => flag(p.bit),
    "live" => flag(p.live),
    "mate" => mate,
});

fields!(EVENT, EVENT_LEN, event(e: &Event, f: Frame) {
    "kind" => e.kind as u8,
    "actor" => e.actor,
    "target" => e.target,
    "limb" => e.limb as u8,
    "tackle" => e.tackle as u8,
    "result" => e.outcome as u8,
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

/// The simulation always raids toward +x; side 1 is shown turned half way round, which keeps left and right true.
pub fn write(s: &Sim, out: &mut [f32; VIEW_LEN]) {
    let f = if s.raiding == 1 { Frame { m: -1.0, turn: PI } } else { Frame { m: 1.0, turn: 0.0 } };
    head(out, s, f);
    for (i, p) in s.p.iter().enumerate() {
        player(&mut out[PLAYERS_AT + i * PLAYER_LEN..], p, s.linked(i).map_or(NOBODY, |j| j as i8), f);
    }
    out[EVENTS_AT] = s.event_count as f32;
    for (i, e) in s.events[..s.event_count].iter().enumerate() {
        event(&mut out[EVENTS_AT + 1 + i * EVENT_LEN..], e, f);
    }
}
