//! Writes the TypeScript half of the boundary, so names, order and offsets have one source.
use crate::kinds::*;
use crate::tune::T;
use crate::view;
use crate::world::SNAPSHOT_MAX;
use core::fmt::{Result, Write};

fn list(o: &mut dyn Write, name: &str, items: &[&str]) -> Result {
    write!(o, "export const {name} = [")?;
    for (i, s) in items.iter().enumerate() {
        write!(o, "{}'{s}'", if i == 0 { "" } else { ", " })?;
    }
    writeln!(o, "] as const;")
}

fn offsets(o: &mut dyn Write, name: &str, items: &[&str]) -> Result {
    write!(o, "export const {name} = {{ ")?;
    for (i, s) in items.iter().enumerate() {
        write!(o, "{s}: {i}, ")?;
    }
    writeln!(o, "}} as const;")
}

pub fn typescript(o: &mut dyn Write) -> Result {
    writeln!(o, "// Generated from super/sim by build.mjs.")?;
    list(o, "ACT", Act::NAMES)?;
    list(o, "LIMB", Limb::NAMES)?;
    list(o, "TACKLE", TackleKind::NAMES)?;
    list(o, "PHASE", Phase::NAMES)?;
    list(o, "RESULT", Outcome::NAMES)?;
    list(o, "EVADE", EvadeKind::NAMES)?;
    list(o, "TEMPER", Temper::NAMES)?;
    list(o, "GUARD", Guard::NAMES)?;
    list(o, "MODE", Mode::NAMES)?;
    list(o, "DIFFICULTY", Difficulty::NAMES)?;
    list(o, "SKILL", Skill::NAMES)?;
    list(o, "EVENT", EventKind::NAMES)?;
    offsets(o, "HEAD", view::HEAD)?;
    offsets(o, "PLAYER", view::PLAYER)?;
    offsets(o, "EVENT_FIELD", view::EVENT)?;
    writeln!(o, "export const PLAYER_STRIDE = {};", view::PLAYER_LEN)?;
    writeln!(o, "export const EVENT_STRIDE = {};", view::EVENT_LEN)?;
    writeln!(o, "export const PLAYERS_AT = {};", view::PLAYERS_AT)?;
    writeln!(o, "export const EVENTS_AT = {};", view::EVENTS_AT)?;
    writeln!(o, "export const VIEW_LENGTH = {};", view::VIEW_LEN)?;
    writeln!(o, "export const READS = {};", T.zone_reads)?;
    writeln!(o, "export const SNAPSHOT_MAX = {SNAPSHOT_MAX};")?;
    writeln!(o, "export const BREATH = {};", T.breath)?;
    writeln!(
        o,
        "export const COURT_CHECK = {{ halfLength: {}, halfWidth: {}, lobby: {}, baulk: {}, bonus: {} }} as const;",
        T.court.half_length, T.court.half_width, T.court.lobby, T.court.baulk, T.court.bonus
    )
}
