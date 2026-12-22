//! Writes the TypeScript half of the protocol, so that both ends have one source.
use crate::room::{HALVES, LATE_SECONDS, SEAT_SECONDS};
use crate::talk::*;
use crate::{frame, image, wire};
use std::fmt::Write;
use std::sync::LazyLock;

/// A page built for another protocol is turned away at the door.
pub static PROTOCOL: LazyLock<String> = LazyLock::new(|| {
    let hash = |seed: u32| body().bytes().fold(seed, |h, b| (h ^ b as u32).wrapping_mul(0x0100_0193));
    format!("{:08x}", hash(0x811c_9dc5))
});

fn body() -> String {
    let mut o = String::new();
    let _ = writeln!(o, "export const ASK = {{\n{}\n}} as const;", Ask::ts());
    let _ = writeln!(o, "export const TELL = {{\n{}\n}} as const;", Tell::ts());
    let names: Vec<String> = No::NAMES.iter().map(|n| format!("'{n}'")).collect();
    let _ = writeln!(o, "export const NO = [{}] as const;", names.join(", "));
    let _ = writeln!(o, "export const MOVES = {MOVES};\nexport const FRAME = {FRAME};\nexport const BATCH = {BATCH};");
    let _ = writeln!(o, "export const TOUCH = {TOUCH};\nexport const DODGE = {DODGE};\nexport const SWAP = {SWAP};");
    let _ = writeln!(o, "export const WATCH = {WATCH};\nexport const ANY = {ANY};\nexport const NAME_LENGTH = {NAME};");
    let _ = writeln!(o, "export const HALVES = {HALVES:?} as const;\nexport const LATE_SECONDS = {LATE_SECONDS};\nexport const SEAT_SECONDS = {SEAT_SECONDS};");
    let _ = writeln!(o, "export const SIZES = {:?} as const;", wire::SIZES);
    frame::typescript(&mut o);
    image::typescript(&mut o);
    o
}

pub fn typescript() -> String {
    format!("// Generated from super/server by `super-server abi`.\nexport const PROTOCOL = '{}';\n{}", *PROTOCOL, body())
}
