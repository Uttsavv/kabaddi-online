//! A frame: what one person gets thirty times a second. A few bytes for him alone, then the part that is the same for everybody.
use crate::image::{Image, Own, redact, snapshot};
use crate::talk::FRAME;
use crate::wire::{Bits, Unbits};
use std::fmt::Write;
use super_sim::view::EVENT;
use super_sim::world::{Sim, World};
use super_sim::{Event, EventKind};

/// Ticks between two frames.
pub const EVERY: u32 = 2;

/// For each number of an event: bits, steps in one unit, and what is added to keep it above zero.
const EVENT_BITS: [(u32, i32, i32); EVENT.len()] = [
    (5, 1, 0),
    (5, 1, 1),
    (5, 1, 1),
    (2, 1, 0),
    (3, 1, 0),
    (3, 1, 0),
    (3, 1, 0),
    (6, 32, 0),
    (4, 1, 0),
    (11, 64, 1024),
    (7, 32, 0),
    (11, 64, 1024),
    (8, 127, 127),
    (8, 127, 127),
    (1, 1, 0),
    (1, 1, 0),
    (1, 1, 0),
];
const EVENT_COUNT_BITS: u32 = 6;

fn put_event(b: &mut Bits, e: &Event, turned: bool) {
    let f = if turned { -1.0 } else { 1.0 };
    let values = [
        e.kind as u8 as f32,
        e.actor as f32,
        e.target as f32,
        e.limb as u8 as f32,
        e.tackle as u8 as f32,
        e.outcome as u8 as f32,
        e.play as u8 as f32,
        e.power,
        e.count as f32,
        e.pos.x * f,
        e.y,
        e.pos.z * f,
        e.dir.x * f,
        e.dir.z * f,
        e.side as f32,
        e.super_raid as u8 as f32,
        e.super_tackle as u8 as f32,
    ];
    for (v, (bits, scale, add)) in values.into_iter().zip(EVENT_BITS) {
        let q = (v * scale as f32).round() as i32 + add;
        b.put(q.clamp(0, (1 << bits) - 1) as u32, bits);
    }
}

/// The running picture of one match, told to everybody at once.
#[derive(Default)]
pub struct Teller {
    image: Image,
    started: bool,
    events: Vec<(Event, bool)>,
    ticks: u32,
    /// Ticks the last frame covered.
    passed: u32,
    now: Vec<u8>,
}

impl Teller {
    /// To be called after every step.
    pub fn see(&mut self, sim: &Sim) {
        self.ticks += 1;
        let turned = sim.mirrored();
        self.events.extend(sim.events[..sim.event_count].iter().filter(|e| e.kind != EventKind::Play).map(|&e| (e, turned)));
    }

    pub fn started(&self) -> bool {
        self.started
    }

    /// The part of the next frame that is the same for everybody.
    pub fn tell(&mut self, w: &World) -> Vec<u8> {
        self.now = snapshot(&redact(w));
        let mut b = Bits::default();
        let events = self.events.len().min((1 << EVENT_COUNT_BITS) - 1);
        b.flag(!self.started);
        b.put(self.ticks.min(7), 3);
        b.put(events as u32, EVENT_COUNT_BITS);
        self.events[..events].iter().for_each(|(e, turned)| put_event(&mut b, e, *turned));
        if self.started {
            self.image.advance(&self.now, self.ticks as i32, &mut b);
        } else {
            let mut first = Bits::default();
            self.image.advance(&self.now, 0, &mut first);
            self.image.whole(&mut b);
        }
        b.close();
        self.started = true;
        self.passed = std::mem::take(&mut self.ticks);
        self.events.clear();
        b.out
    }

    /// The same moment for somebody who has missed what came before.
    pub fn whole(&self) -> Vec<u8> {
        whole(&self.image)
    }

    /// What he gets for himself: from nothing when `was` is `None`.
    pub fn own(&self, was: Option<Own>, man: usize, b: &mut Bits) -> Own {
        let ticks = if was.is_some() { self.passed as i32 } else { 0 };
        let mut own = was.unwrap_or_default();
        self.image.own(&mut own, &self.now, man, ticks, b);
        own
    }
}

fn whole(image: &Image) -> Vec<u8> {
    let mut b = Bits::default();
    b.flag(true);
    b.put(0, 3 + EVENT_COUNT_BITS);
    image.whole(&mut b);
    b.close();
    b.out
}

/// Follows a match a few seconds late, so that somebody who comes to watch can be told how it stands there.
#[derive(Default)]
pub struct Follower(Option<Image>);

impl Follower {
    pub fn follow(&mut self, shared: &[u8]) -> Option<()> {
        let mut b = Unbits::new(shared);
        let start = b.flag()?;
        let ticks = b.get(3)?;
        for _ in 0..b.get(EVENT_COUNT_BITS)? {
            EVENT_BITS.iter().try_for_each(|&(bits, ..)| b.get(bits).map(drop))?;
        }
        if start {
            self.0 = Some(Image::default());
        }
        self.0.as_mut()?.follow(if start { 0 } else { ticks as i32 }, &mut b)
    }
    pub fn whole(&self) -> Option<Vec<u8>> {
        self.0.as_ref().map(whole)
    }
}

/// The head of a frame: whom he drives, who would take over, and how early his inputs come.
pub fn head(driving: Option<usize>, relief: Option<usize>, margin: i8) -> Vec<u8> {
    let nibble = |p: Option<usize>| p.map_or(0, |i| i as u8 + 1);
    vec![FRAME, nibble(driving) | nibble(relief) << 4, margin as u8]
}

pub fn typescript(o: &mut String) {
    let rows: Vec<String> = EVENT.iter().zip(EVENT_BITS).map(|(name, (bits, scale, add))| format!("  ['{name}', {bits}, {scale}, {add}],")).collect();
    let _ = writeln!(o, "/** name, bits, scale, add */\nexport const EVENT_BITS = [\n{}\n] as const;", rows.join("\n"));
    let _ = writeln!(o, "export const EVENT_COUNT_BITS = {EVENT_COUNT_BITS};\nexport const FRAME_TICKS = {EVERY};");
}
