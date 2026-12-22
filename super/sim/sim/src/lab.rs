//! The same numbers as `tune::GAME`, but they can be changed while a raid runs. Only the workbench is built with this.
#![allow(unsafe_code)]
use crate::tune::{GAME, Tune};
use crate::world::{PLAYERS, Sim};
use core::cell::UnsafeCell;
use core::ops::Deref;

pub struct Lab(UnsafeCell<Tune>);

// SAFETY: this build is only ever loaded as wasm without threads.
unsafe impl Sync for Lab {}

impl Deref for Lab {
    type Target = Tune;
    fn deref(&self) -> &Tune {
        // SAFETY: `set` is the only writer and never runs while the simulation holds a reference.
        unsafe { &*self.0.get() }
    }
}

pub static T: Lab = Lab(UnsafeCell::new(GAME));

trait Knob {
    fn read(&self) -> f32;
    fn write(&mut self, v: f32);
}

macro_rules! knob {
    ($($t:ty),*) => {$(
        impl Knob for $t {
            fn read(&self) -> f32 { *self as f32 }
            fn write(&mut self, v: f32) { *self = v as $t; }
        }
    )*};
}
knob!(f32, u8, u16);

macro_rules! knobs {
    ($([$($path:tt)+])*) => {
        pub const NAMES: &[&str] = &[$(stringify!($($path)+)),*];
        const READ: &[fn(&Tune) -> f32] = &[$(|t| t.$($path)+.read()),*];
        const WRITE: &[fn(&mut Tune, f32)] = &[$(|t, v| t.$($path)+.write(v)),*];
    };
}

knobs! {
    [prowl.forward] [prowl.side] [prowl.back] [prowl.accel] [prowl.brake] [sprint.forward] [sprint.accel] [turn_home]
    [defend.forward] [defend.side] [defend.back] [defend.accel]
    [touch_range] [touch_startup] [touch_speed] [touch_recover[0]] [touch_recover[1]] [hand_reach] [foot_reach]
    [feint_span] [feint_sight] [feint_tired] [feint_fade] [nerve[0]] [nerve[1]] [lure_time] [lure_speed]
    [cut.distance] [cut.span] [cut.safe] [hop.distance] [hop_height] [dubki.distance] [dodge_stamina] [stamina_regen]
    [slow_ticks] [slow_flow] [slow_pace] [stop_touch] [stop_grab] [finish_ticks] [finish_flow] [breath]
    [grip_start] [grip_join] [grip_rate[0]] [grip_rate[1]] [heave] [lunge] [drag_speed[0]] [drag_speed[1]] [clasp_ticks] [max_holders] [shove]
    [keep] [bait_keep] [anchor_speed] [gate_depth] [gate_gap]
    [levels[0].reaction_ticks] [levels[0].windup] [levels[0].bite] [levels[0].slip] [levels[0].punish] [levels[0].guards] [levels[0].run] [levels[0].rest]
    [levels[0].still] [levels[0].side] [levels[0].deep] [levels[0].loiter] [levels[0].wait] [levels[0].rush] [levels[0].together] [levels[0].perfect]
    [levels[1].reaction_ticks] [levels[1].windup] [levels[1].bite] [levels[1].slip] [levels[1].punish] [levels[1].guards] [levels[1].run] [levels[1].rest]
    [levels[1].still] [levels[1].side] [levels[1].deep] [levels[1].loiter] [levels[1].wait] [levels[1].rush] [levels[1].together] [levels[1].perfect]
    [levels[2].reaction_ticks] [levels[2].windup] [levels[2].bite] [levels[2].slip] [levels[2].punish] [levels[2].guards] [levels[2].run] [levels[2].rest]
    [levels[2].still] [levels[2].side] [levels[2].deep] [levels[2].loiter] [levels[2].wait] [levels[2].rush] [levels[2].together] [levels[2].perfect]
}

pub fn get(knob: usize) -> f32 {
    READ.get(knob).map_or(f32::NAN, |read| read(&T))
}

pub fn set(knob: usize, value: f32) {
    if let Some(write) = WRITE.get(knob) {
        // SAFETY: see `Deref`.
        write(unsafe { &mut *T.0.get() }, value);
    }
}

pub const MAN: usize = 5;
pub const HEAD: usize = 28;
pub const MIND: usize = HEAD + MAN * PLAYERS;

/// What the defence is thinking, for the workbench: the squad's own counters beside the limits that make it act, then each man's errand. In the simulation's own space.
pub fn mind(s: &Sim) -> [f32; MIND] {
    let (q, level) = (&s.squad, T.level(s.config.difficulty));
    let low = s.breath < 6.0;
    let hurry = match (s.few, low) {
        (true, true) => 0.4,
        (true, false) => 0.8,
        (false, true) => 0.5,
        (false, false) => 1.0,
    };
    let loiter = if s.few { level.wait } else { level.loiter };
    let close = s.defenders().map(|i| s.p[i].brain.close_t).fold(0.0, f32::max);
    let open = s.glimpse(level.reaction_ticks).open;
    #[rustfmt::skip]
    let head: [f32; HEAD] = [
        q.play as u8 as f32, q.play_t, q.lead as f32, q.mate as f32, q.sprung as u8 as f32, q.cool, q.way, q.anchor.x, q.anchor.z, open as u8 as f32, s.stake() as f32, s.few as u8 as f32,
        q.deep_t, level.deep * if s.few { hurry } else { 1.0 }, q.side_t, level.side * hurry, q.corner_t, 0.5, q.back_t, if s.few { 0.25 } else { 0.3 },
        q.still_t, level.still * hurry, q.loiter_t, loiter * hurry, q.rush_t, level.rush, close, q.feints,
    ];
    let mut out = [0.0; MIND];
    out[..HEAD].copy_from_slice(&head);
    for (p, o) in s.p.iter().zip(out[HEAD..].chunks_exact_mut(MAN)) {
        let b = &p.brain;
        o.copy_from_slice(&[b.job as u8 as f32, b.post.x, b.post.z, b.delay, b.kind as u8 as f32]);
    }
    out
}
