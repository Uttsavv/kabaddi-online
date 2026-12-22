//! What a page may know of the world, as whole numbers, and how one picture is told as the difference from the last.
//! Every field of the sim's snapshot is listed here as shared, own or hidden. A test fails for one that is not, so a new one is never sent by accident.
use crate::wire::{Bits, Unbits};
use std::fmt::Write;
use std::sync::LazyLock;
use super_sim::world::{PLAYERS, World};
use super_sim::*;
use super_sim::{math::TAU, wire::Wire, wire::Writer};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Flag,
    U8,
    I8,
    U16,
    U32,
    F32,
    Angle,
}

#[derive(Clone, Copy, Debug)]
pub struct Field {
    /// Where it lies in the snapshot; for a player's field, in the first player's.
    pub at: u16,
    pub kind: Kind,
    /// Steps in one unit, or in a full turn.
    pub scale: i32,
    /// Error left alone.
    pub slack: i32,
    /// Steps it moves by itself every tick.
    pub rate: i32,
    /// 1 + the index in its list of the velocity that moves it.
    pub by: u8,
}

/// Sends a player's own numbers this much finer.
pub const FINER: i32 = 16;
pub const FINER_BITS: u32 = 6;
const VELOCITY_STEPS: i32 = 32;
const PLACE_STEPS: i32 = 256;

pub type Groups = Vec<Vec<Field>>;

pub struct Schema {
    pub world: Groups,
    pub player: Groups,
    /// Fields of `player`, counted through its groups, that their own man gets finer.
    pub fine: Vec<usize>,
    /// Sent only to the person who drives the man.
    pub own: Vec<Field>,
    pub stride: usize,
    pub length: usize,
    world_count: usize,
    player_count: usize,
}

trait Poke {
    const KIND: Kind;
    /// Makes every byte of it 1.
    fn poke(&mut self);
}
macro_rules! poke {
    ($($t:ty = $k:ident $v:expr;)*) => {$(impl Poke for $t {
        const KIND: Kind = Kind::$k;
        fn poke(&mut self) { *self = $v; }
    })*};
}
poke! {
    bool = Flag true; u8 = U8 1; i8 = I8 1; u16 = U16 0x0101; u32 = U32 0x0101_0101; f32 = F32 f32::from_bits(0x0101_0101);
    Difficulty = U8 Difficulty::from_code(1); Skill = U8 Skill::from_code(1); Mode = U8 Mode::from_code(1); Style = U8 Style::from_code(1); Phase = U8 Phase::from_code(1);
    Lesson = U8 Lesson::from_code(1); Outcome = U8 Outcome::from_code(1); Play = U8 Play::from_code(1); Role = U8 Role::from_code(1); Act = U8 Act::from_code(1);
    Limb = U8 Limb::from_code(1); TackleKind = U8 TackleKind::from_code(1);
}

pub fn snapshot(w: &World) -> Vec<u8> {
    let mut size = Writer { buf: &mut [], at: 0 };
    w.put(&mut size);
    let mut out = vec![0; size.at];
    w.put(&mut Writer { buf: &mut out, at: 0 });
    out
}

fn spot(poke: impl Fn(&mut World)) -> std::ops::Range<usize> {
    let mut w = World::default();
    let before = snapshot(&w);
    poke(&mut w);
    let after = snapshot(&w);
    let changed: Vec<usize> = (0..after.len()).filter(|&i| after[i] != before[i]).collect();
    changed[0]..changed[changed.len() - 1] + 1
}

fn field<T: Poke>(find: impl Fn(&mut World) -> &mut T) -> Field {
    Field { at: spot(|w| find(w).poke()).start as u16, kind: T::KIND, scale: 1, slack: 0, rate: 0, by: 0 }
}

impl Field {
    fn steps(self, scale: i32) -> Field {
        Field { scale, ..self }
    }
    fn about(self) -> Field {
        Field { slack: 1, ..self }
    }
    fn rate(self, rate: i32) -> Field {
        Field { rate, ..self }
    }
    fn by(self, velocity: u8) -> Field {
        Field { by: velocity + 1, ..self }
    }
    fn turn(self, scale: i32) -> Field {
        Field { kind: Kind::Angle, scale, ..self }
    }

    fn read(&self, from: &[u8], base: usize, finer: i32) -> i32 {
        let at = self.at as usize + base;
        let four = || from[at..at + 4].try_into().expect("four bytes");
        let scale = (self.scale * finer) as f32;
        match self.kind {
            Kind::Flag | Kind::U8 => from[at] as i32,
            Kind::I8 => from[at] as i8 as i32,
            Kind::U16 => u16::from_le_bytes([from[at], from[at + 1]]) as i32,
            Kind::U32 => u32::from_le_bytes(four()) as i32,
            Kind::F32 => (f32::from_le_bytes(four()) * scale).round().clamp(-1e9, 1e9) as i32,
            Kind::Angle => (f32::from_le_bytes(four()) / TAU * scale).round() as i32 & (self.scale * finer - 1),
        }
    }
    fn gap(&self, to: i32, from: i32, finer: i32) -> i32 {
        let d = to.wrapping_sub(from);
        if self.kind == Kind::Angle {
            let turn = self.scale * finer;
            ((d + turn / 2) & (turn - 1)) - turn / 2
        } else {
            d
        }
    }
    fn add(&self, a: i32, d: i32) -> i32 {
        if self.kind == Kind::Angle { a.wrapping_add(d) & (self.scale - 1) } else { a.wrapping_add(d) }
    }
    fn guess(&self, was: i32, velocity: [i32; 2], ticks: i32) -> i32 {
        let moved = match self.by {
            0 => self.rate.wrapping_mul(ticks),
            v => velocity[v as usize - 1].wrapping_mul(ticks).wrapping_mul(PLACE_STEPS / VELOCITY_STEPS) / 60,
        };
        self.add(was, moved)
    }
}

pub static SCHEMA: LazyLock<Schema> = LazyLock::new(schema);

fn schema() -> Schema {
    macro_rules! w { ($($p:tt)+) => { field(|w| &mut w.$($p)+) }; }
    macro_rules! p { ($($p:tt)+) => { field(|w| &mut w.p[0].$($p)+) }; }
    let slots = |find: fn(&mut World, usize) -> &mut i8| (0..14).map(move |i| field(move |w| find(w, i)));
    let world = vec![
        vec![
            w!(tick).rate(1),
            w!(time).steps(60).about().rate(1),
            w!(phase_t).steps(60).about().rate(1),
            w!(breath).steps(60).about().rate(-1),
            w!(clock).steps(60).about().rate(-1),
        ],
        vec![w!(flow).steps(256), w!(pace).steps(256), w!(stop), w!(slow), w!(slow_flow).steps(256), w!(slow_pace).steps(256)],
        vec![w!(danger).steps(64).about(), w!(threat.x).steps(16).about(), w!(threat.z).steps(16).about(), w!(squad.still_t).steps(30).about(), w!(squad.rush_t).steps(30).about()],
        vec![w!(deepest).steps(16).about(), w!(bonus_t).steps(60).about(), w!(grip).steps(256), w!(held_t).steps(60).about().rate(1), w!(heave_t).steps(60).about().rate(1)],
        vec![
            w!(phase),
            w!(raiding),
            w!(raider),
            w!(baulk),
            w!(bonus),
            w!(bonus_open),
            w!(few),
            w!(strays),
            w!(lobbies),
            w!(crossed),
            w!(tags),
            w!(hands),
            w!(do_or_die),
            w!(raid_no),
            w!(outcome),
            w!(points),
            w!(earned),
            w!(squad.play),
            w!(pilot.style),
        ],
        [w!(score[0]), w!(score[1]), w!(out_count[0]), w!(out_count[1]), w!(empties[0]), w!(empties[1]), w!(half_no), w!(turned), w!(interval), w!(extra)]
            .into_iter()
            .chain(slots(|w, i| &mut w.outs[i / 7][i % 7]))
            .collect(),
        vec![w!(config.difficulty), w!(config.skill), w!(config.mode), w!(config.side), w!(config.raids), w!(config.half)],
    ];
    let player = vec![
        vec![
            p!(vel.x).steps(VELOCITY_STEPS).about(),
            p!(vel.z).steps(VELOCITY_STEPS).about(),
            p!(pos.x).steps(PLACE_STEPS).about().by(0),
            p!(pos.z).steps(PLACE_STEPS).about().by(1),
            p!(yaw).turn(512).about(),
        ],
        vec![
            p!(act),
            p!(act_t).steps(60).about().rate(1),
            p!(act_span).steps(240),
            p!(act_hit).steps(240),
            p!(dir.x).steps(127),
            p!(dir.z).steps(127),
            p!(target),
            p!(limb),
            p!(tackle),
            p!(live),
            p!(hit),
            p!(clasp),
            p!(sprawl),
        ],
        vec![
            p!(y).steps(128).about(),
            p!(intent).steps(64).about(),
            p!(stamina).steps(64).about(),
            p!(aura).steps(64),
            p!(safe_t).steps(60).about(),
            p!(lean).steps(64).about(),
            p!(offset.x).steps(64).about(),
            p!(offset.z).steps(64).about(),
        ],
        vec![p!(role), p!(link), p!(raider), p!(human), p!(on_mat), p!(touched), p!(spent), p!(baiting), p!(running), p!(ready)],
        vec![p!(id), p!(side), p!(slot)],
    ];
    let own = vec![
        p!(wish.x).steps(1024),
        p!(wish.z).steps(1024),
        p!(was_touch),
        p!(was_dodge),
        p!(buf_touch),
        p!(buf_dodge),
        p!(travel).steps(256),
        p!(steer).steps(64),
        p!(odds).steps(256),
        p!(pull_t).steps(60).about().rate(1),
        p!(home_t).steps(240),
    ];
    let count = |g: &Groups| g.iter().map(Vec::len).sum();
    let stride = field(|w| &mut w.p[1].id).at - field(|w| &mut w.p[0].id).at;
    let fine = player.iter().take(2).flatten().enumerate().filter(|(_, f)| matches!(f.kind, Kind::F32 | Kind::Angle) && f.scale != 127).map(|(i, _)| i).collect();
    Schema { world_count: count(&world), player_count: count(&player), world, player, fine, own, stride: stride as usize, length: snapshot(&World::default()).len() }
}

/// The sim's own mark on a snapshot, which changes whenever its layout does.
pub fn sim_version() -> [u8; 4] {
    let mut buf = [0; super_sim::world::SNAPSHOT_MAX];
    super_sim::world::Sim::new(Config::default()).snapshot(&mut buf);
    buf[..4].try_into().expect("four bytes")
}

/// A snapshot with nothing in it, for the page to write the numbers it gets into.
pub fn blank() -> Vec<u8> {
    let mut w = World::default();
    (w.squad.lead, w.squad.mate, w.pilot.watch, w.squad.way) = (-1, -1, -1, 1.0);
    snapshot(&w)
}

/// Their plan stays hidden from the raider until somebody moves on it.
pub fn redact(w: &World) -> World {
    let mut w = *w;
    let shown = w.phase != Phase::Raid || w.defenders().any(|i| matches!(w.p[i].act, Act::Windup | Act::Tackle | Act::Hold));
    if !shown {
        w.squad.play = Play::default();
    }
    w
}

#[derive(Clone, PartialEq, Debug)]
pub struct Image(Box<[i32]>);

impl Default for Image {
    fn default() -> Self {
        Image(vec![0; SCHEMA.world_count + PLAYERS * SCHEMA.player_count].into())
    }
}

/// The groups of the world, then those of each player, with where they start in the image and the snapshot.
fn sections() -> impl Iterator<Item = (&'static Groups, usize, usize)> {
    let s = &*SCHEMA;
    std::iter::once((&s.world, 0, 0)).chain((0..PLAYERS).map(|i| (&s.player, s.world_count + i * s.player_count, i * s.stride)))
}

fn put_change(b: &mut Bits, f: &Field, d: i32) {
    b.flag(d != 0);
    if d != 0 && f.kind != Kind::Flag {
        b.number(d);
    }
}
fn get_change(b: &mut Unbits, f: &Field) -> Option<i32> {
    Some(match (b.flag()?, f.kind) {
        (false, _) => 0,
        (true, Kind::Flag) => 1,
        (true, _) => b.number()?,
    })
}
fn changed(f: &Field, guess: i32, d: i32) -> i32 {
    if f.kind == Kind::Flag { guess ^ d & 1 } else { f.add(guess, d) }
}

impl Image {
    /// Moves on to `next`, a snapshot `ticks` later, and tells how. The image keeps what the reader will have, so small errors never add up.
    pub fn advance(&mut self, next: &[u8], ticks: i32, b: &mut Bits) {
        self.tell(ticks, b, |f, _, base| f.read(next, base, 1));
    }
    /// Tells everything, to someone who has nothing.
    pub fn whole(&self, b: &mut Bits) {
        Image::default().tell(0, b, |_, i, _| self.0[i]);
    }

    fn tell(&mut self, ticks: i32, b: &mut Bits, truth: impl Fn(&Field, usize, usize) -> i32) {
        let mut changes = [[0i32; 32]; 8];
        let mut hot = [false; 8];
        for (groups, start, base) in sections() {
            let width: usize = groups.iter().map(Vec::len).sum();
            let was = &mut self.0[start..start + width];
            let mut i = 0;
            // The guess uses the old velocities, which are overwritten first.
            let velocity = [was[0], was[1]];
            for (g, fields) in groups.iter().enumerate() {
                hot[g] = false;
                for (k, f) in fields.iter().enumerate() {
                    let guess = f.guess(was[i], velocity, ticks);
                    let d = f.gap(truth(f, start + i, base), guess, 1);
                    let d = if d.abs() <= f.slack && ticks != 0 { 0 } else { d };
                    changes[g][k] = d;
                    hot[g] |= d != 0;
                    was[i] = changed(f, guess, d);
                    i += 1;
                }
            }
            b.flag(hot[..groups.len()].contains(&true));
            if hot[..groups.len()].contains(&true) {
                for (g, fields) in groups.iter().enumerate() {
                    b.flag(hot[g]);
                    if hot[g] {
                        fields.iter().zip(changes[g]).for_each(|(f, d)| put_change(b, f, d));
                    }
                }
            }
        }
    }

    /// Follows what `advance` or `whole` told. A default image is the start for `whole`, with no ticks passed.
    pub fn follow(&mut self, ticks: i32, b: &mut Unbits) -> Option<()> {
        for (groups, start, _) in sections() {
            let width: usize = groups.iter().map(Vec::len).sum();
            let was = &mut self.0[start..start + width];
            let velocity = [was[0], was[1]];
            let any = b.flag()?;
            let mut i = 0;
            for fields in groups {
                let hot = any && b.flag()?;
                for f in fields {
                    let guess = f.guess(was[i], velocity, ticks);
                    was[i] = changed(f, guess, if hot { get_change(b, f)? } else { 0 });
                    i += 1;
                }
            }
        }
        Some(())
    }

    /// What only the person who drives man `i` gets: the same numbers finer, and what his thumbs have done.
    pub fn own(&self, was: &mut Own, next: &[u8], i: usize, ticks: i32, b: &mut Bits) {
        let s = &*SCHEMA;
        let fields: Vec<&Field> = s.player.iter().flatten().collect();
        let (start, base) = (s.world_count + i * s.player_count, i * s.stride);
        for &k in &s.fine {
            let f = fields[k];
            let d = f.gap(f.read(next, base, FINER), self.0[start + k] * FINER, FINER);
            let top = 1 << (FINER_BITS - 1);
            b.put((d.clamp(-top, top - 1) + top) as u32, FINER_BITS);
        }
        for (f, was) in s.own.iter().zip(&mut was.0) {
            let guess = was.wrapping_add(f.rate * ticks);
            let d = f.read(next, base, 1).wrapping_sub(guess);
            let d = if d.abs() <= f.slack { 0 } else { d };
            put_change(b, f, d);
            *was = changed(f, guess, d);
        }
    }
}

#[derive(Clone, Default)]
pub struct Own([i32; 11]);

pub fn typescript(o: &mut String) {
    let s = &*SCHEMA;
    let row = |f: &Field| format!("[{}, {}, {}, {}, {}, {}]", f.at, f.kind as u8, f.scale, f.slack, f.rate, f.by);
    let rows = |fields: &[Field]| fields.iter().map(row).collect::<Vec<_>>().join(", ");
    let kinds = ["flag", "u8", "i8", "u16", "u32", "f32", "angle"];
    let _ = writeln!(o, "export const KIND = {{ {} }} as const;", kinds.iter().enumerate().map(|(i, k)| format!("{k}: {i}")).collect::<Vec<_>>().join(", "));
    let _ = writeln!(o, "/** at, kind, scale, slack, rate, by */\nexport type Field = readonly [number, number, number, number, number, number];");
    for (name, groups) in [("WORLD_FIELDS", &s.world), ("PLAYER_FIELDS", &s.player)] {
        let _ = writeln!(o, "export const {name}: readonly (readonly Field[])[] = [");
        groups.iter().for_each(|g| _ = writeln!(o, "  [{}],", rows(g)));
        let _ = writeln!(o, "];");
    }
    let _ = writeln!(o, "export const OWN_FIELDS: readonly Field[] = [{}];", rows(&s.own));
    let _ = writeln!(o, "export const FINE_FIELDS: readonly number[] = {:?};", s.fine);
    let _ = writeln!(o, "export const FINER = {FINER};\nexport const FINER_BITS = {FINER_BITS};\nexport const DRIFT = {};", PLACE_STEPS / VELOCITY_STEPS);
    let _ = writeln!(o, "export const PLAYER_BYTES = {};\nexport const SNAPSHOT_BYTES = {};", s.stride, s.length);
    let set: Vec<String> = blank().iter().enumerate().filter(|(_, b)| **b != 0).map(|(i, b)| format!("[{i}, {b}]")).collect();
    let _ = writeln!(o, "export const BLANK: readonly (readonly [number, number])[] = [{}];", set.join(", "));
    let _ = writeln!(o, "export const SIM_VERSION = {:?};", sim_version());
}

#[cfg(test)]
mod tests {
    use super::*;
    use super_sim::math::V2;
    use super_sim::world::Sim;

    fn cover<T>(seen: &mut [u8], find: impl Fn(&mut World) -> &mut T, poke: impl Fn(&mut T)) {
        for i in spot(|w| poke(find(w))) {
            seen[i] += 1;
        }
    }

    #[test]
    fn every_byte_of_the_world_is_shared_own_or_hidden() {
        let s = &*SCHEMA;
        let mut seen = vec![0u8; s.length];
        let size = |k: Kind| match k {
            Kind::Flag | Kind::U8 | Kind::I8 => 1,
            Kind::U16 => 2,
            _ => 4,
        };
        for f in s.world.iter().flatten() {
            (0..size(f.kind)).for_each(|i| seen[f.at as usize + i] += 1);
        }
        for p in 0..PLAYERS {
            for f in s.player.iter().flatten().chain(&s.own) {
                (0..size(f.kind)).for_each(|i| seen[f.at as usize + p * s.stride + i] += 1);
            }
        }
        macro_rules! hidden { ($($($p:tt).+),* $(,)?) => { $(cover(&mut seen, |w| &mut w.$($p).+, |x| hide(x));)* }; }
        fn fill(v: &mut V2) {
            (v.x, v.z) = (f32::from_bits(0x0101_0101), f32::from_bits(0x0101_0101));
        }
        trait Hide {
            fn hide(&mut self);
        }
        impl<T: Poke> Hide for T {
            fn hide(&mut self) {
                self.poke();
            }
        }
        fn hide(x: &mut impl Hide) {
            x.hide();
        }
        hidden!(
            config.seed,
            config.raider_slot,
            config.empties,
            config.style,
            rng.state,
            lesson,
            threat_t,
            seen_at,
            seen_acc,
            squad.play_t,
            squad.lead,
            squad.mate,
            squad.cool,
            squad.join_t,
            squad.side_t,
            squad.deep_t,
            squad.corner_t,
            squad.back_t,
            squad.loiter_t,
            squad.feints,
            squad.sprung,
            squad.way,
            pilot.stage,
            pilot.stage_t,
            pilot.side,
            pilot.rest_t,
            pilot.patience,
            pilot.dodge_at,
            pilot.watch,
            pilot.sway,
            pilot.tap_t,
            pilot.greed,
        );
        cover(&mut seen, |w| &mut w.squad.anchor, fill);
        for i in 0..2 {
            cover(&mut seen, |w| &mut w.config.mat[i], u8::poke);
            cover(&mut seen, |w| &mut w.config.captain[i], u8::poke);
            cover(&mut seen, |w| &mut w.next_raider[i], u8::poke);
        }
        for i in 0..PLAYERS {
            let brain = spot(|w| {
                let b = &mut w.p[i].brain;
                b.job = Job::from_code(1);
                b.sway = f32::from_bits(0x0101_0101);
                b.close_t = f32::from_bits(0x0101_0101);
            });
            brain.for_each(|k| seen[k] += 1);
        }
        let glimpses = spot(|w| w.seen[0].pos.x.poke()).start..spot(|w| w.seen_at.poke()).start;
        glimpses.for_each(|k| seen[k] += 1);
        let wrong: Vec<_> = seen.iter().enumerate().filter(|(_, n)| **n != 1).collect();
        assert!(wrong.is_empty(), "bytes listed twice or not at all: {wrong:?}");
    }

    pub fn game(seed: u32) -> Sim {
        Sim::new(Config { seed, mode: Mode::Match, half: 60, mat: [0x7f; 2], skill: Skill::Competent, ..Config::default() })
    }

    #[test]
    fn the_reader_ends_up_where_the_teller_thinks() {
        let mut sim = game(5);
        let (mut told, mut read) = (Image::default(), Image::default());
        for n in 0..4000 {
            sim.step(&[None; PLAYERS]);
            if n % 2 == 1 {
                let mut b = Bits::default();
                told.advance(&snapshot(&sim.w), 2, &mut b);
                b.close();
                read.follow(2, &mut Unbits::new(&b.out)).unwrap();
                assert_eq!(told, read);
            }
        }
        let mut b = Bits::default();
        told.whole(&mut b);
        b.close();
        let mut late = Image::default();
        late.follow(0, &mut Unbits::new(&b.out)).unwrap();
        assert_eq!(late, told);
        let x = SCHEMA.player[0][2];
        let truth = x.read(&snapshot(&sim.w), 0, 1);
        assert!((truth - told.0[SCHEMA.world_count + 2]).abs() <= 1);
    }

    #[test]
    fn a_plan_is_not_told_before_it_shows() {
        let mut sim = game(2);
        let mut kept = 0;
        for _ in 0..6000 {
            sim.step(&[None; PLAYERS]);
            let going = sim.defenders().any(|i| matches!(sim.p[i].act, Act::Windup | Act::Tackle | Act::Hold));
            if sim.phase == Phase::Raid && !going && sim.squad.play != Play::Shape {
                kept += 1;
                assert_eq!(redact(&sim.w).squad.play, Play::Shape);
            }
        }
        assert!(kept > 100);
    }
}
