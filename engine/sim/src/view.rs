//! The match as flat numbers for the renderer. `schema` names every column, so the JavaScript side has no list to keep in step.
use crate::state::*;

macro_rules! columns {
    ($names:ident, $write:ident, $t:ty, |$x:ident| { $($n:literal => $e:expr),* $(,)? }) => {
        pub const $names: &[&str] = &[$($n),*];
        fn $write($x: $t, out: &mut Vec<f32>) { $(out.push($e);)* }
    };
}
fn f(b: bool) -> f32 {
    f32::from(u8::from(b))
}

columns!(HEAD, head, &Match, |m| {
    "tick" => m.tick as f32, "phase" => f32::from(m.phase as u8), "pt" => m.pt, "half" => f32::from(m.half), "raid" => f32::from(m.raid),
    "perHalf" => f32::from(m.cfg.per_half), "score0" => f32::from(m.score[0]), "score1" => f32::from(m.score[1]),
    "empty0" => f32::from(m.empty[0]), "empty1" => f32::from(m.empty[1]), "att" => f32::from(m.att), "raider" => f32::from(m.raider),
    "left" => m.left, "raidTime" => m.cfg.raid_time, "baulk" => f(m.baulk), "bonus" => f(m.bonus), "touches" => m.touches.len() as f32,
    "lobby" => f(m.lobby), "dod" => f(m.do_or_die), "startDef" => f32::from(m.start_def), "tug" => m.tug.clamp(0.0, 1.0), "holdT" => m.hold_t,
    "slow" => m.slow, "golden" => f32::from(m.golden), "chant" => m.chant, "winner" => f32::from(m.winner), "target" => f32::from(m.cfg.target),
    "how" => f32::from(m.res.how as u8), "big" => f32::from(m.res.big as u8), "resTeam" => f32::from(m.res.team),
    "pts0" => f32::from(m.res.pts[0]), "pts1" => f32::from(m.res.pts[1]), "resTouches" => f32::from(m.res.touches), "resBonus" => f(m.res.bonus),
    "star" => f32::from(m.res.star), "loser" => f32::from(m.res.loser), "dragged" => f(m.res.dragged), "allOut" => f32::from(m.res.all_out),
    "call0" => m.call_cool[0], "call1" => m.call_cool[1],
    "threatBy" => m.threat().map_or(-1.0, |t| t.by as f32), "threatEta" => m.threat().map_or(9.0, |t| t.eta),
    "reach" => m.raider().and_then(|r| m.pick_target(r, crate::tuning::KICK.reach + 0.75)).map_or(-1.0, |i| i as f32),
    "eventId" => f32::from(m.event_id),
    "touch0" => f32::from(m.stats[0].touch), "touch1" => f32::from(m.stats[1].touch), "tackle0" => f32::from(m.stats[0].tackle), "tackle1" => f32::from(m.stats[1].tackle),
    "bonus0" => f32::from(m.stats[0].bonus), "bonus1" => f32::from(m.stats[1].bonus), "raids0" => f32::from(m.stats[0].raids), "raids1" => f32::from(m.stats[1].raids),
    "success0" => f32::from(m.stats[0].success), "success1" => f32::from(m.stats[1].success),
    "superRaid0" => f32::from(m.stats[0].super_raid), "superRaid1" => f32::from(m.stats[1].super_raid),
    "superTackle0" => f32::from(m.stats[0].super_tackle), "superTackle1" => f32::from(m.stats[1].super_tackle),
    "allOut0" => f32::from(m.stats[0].all_out), "allOut1" => f32::from(m.stats[1].all_out),
});
columns!(PLAYER, player, &Player, |p| {
    "x" => p.pos.x, "z" => p.pos.z, "vx" => p.vel.x, "vz" => p.vel.z, "yaw" => p.yaw, "st" => f32::from(p.st as u8), "k" => f32::from(p.kind as u8),
    "t" => p.t, "tgt" => f32::from(p.target), "wind" => p.wind, "out" => f(p.out), "seat" => f32::from(p.seat), "touched" => f(p.touched),
    "boost" => p.boost, "cool" => p.cool, "call" => p.call, "form" => f32::from(p.form), "dx" => p.dir.x, "dz" => p.dir.z, "hit" => f32::from(p.hit),
    "mx" => p.input.stick.x, "mz" => p.input.stick.z, "link" => -1.0,
});
columns!(EVENT, event, &Event, |e| {
    "id" => f32::from(e.id), "type" => f32::from(e.kind as u8), "p" => f32::from(e.p), "q" => f32::from(e.q), "k" => f32::from(e.k as u8),
    "n" => f32::from(e.n), "x" => e.at.x, "z" => e.at.z,
});

/// Head, 14 players, then the event ring padded to its full length.
pub fn fill(m: &Match, out: &mut Vec<f32>) {
    out.clear();
    head(m, out);
    for p in &m.players {
        player(p, out);
    }
    // A chain shows as each player's right-hand neighbour.
    let link = PLAYER.len() - 1;
    for (a, b) in m.link_pairs() {
        out[HEAD.len() + a * PLAYER.len() + link] = b as f32;
    }
    for e in &m.events {
        event(e, out);
    }
    out.resize(HEAD.len() + 14 * PLAYER.len() + EVENTS * EVENT.len(), 0.0);
}

fn names(v: &[&str]) -> String {
    format!("[{}]", v.iter().map(|s| format!("\"{s}\"")).collect::<Vec<_>>().join(","))
}
pub fn schema() -> String {
    use crate::tuning::{self as t, court};
    let lists = [
        ("head", HEAD),
        ("player", PLAYER),
        ("event", EVENT),
        ("Phase", Phase::NAMES),
        ("St", St::NAMES),
        ("Kind", Kind::NAMES),
        ("Ev", Ev::NAMES),
        ("How", How::NAMES),
        ("Big", Big::NAMES),
        ("Drill", Drill::NAMES),
    ];
    let numbers = [
        ("halfL", court::HALF_L),
        ("halfW", court::HALF_W),
        ("lobby", court::LOBBY),
        ("baulk", court::BAULK),
        ("bonus", court::BONUS),
        ("dt", t::DT),
        ("tag", t::TAG.reach),
        ("kick", t::KICK.reach),
        ("tagEnd", t::TAG.end),
        ("kickEnd", t::KICK.end),
        ("tackleRange", t::TACKLE_RANGE),
        ("closeRange", t::CLOSE_RANGE),
        ("dodgeEnd", t::DODGE_END),
        ("dodgeFree", t::DODGE_FREE),
        ("setTime", t::SET_TIME),
        ("introTime", t::INTRO_TIME),
        ("callCool", t::CALL_COOL),
        ("reachLine", t::REACH_LINE),
    ];
    let a: Vec<_> = lists.iter().map(|(k, v)| format!("\"{k}\":{}", names(v))).collect();
    let b: Vec<_> = numbers.iter().map(|(k, v)| format!("\"{k}\":{v}")).collect();
    format!("{{{},\"events\":{EVENTS},\"C\":{{{}}}}}", a.join(","), b.join(","))
}
