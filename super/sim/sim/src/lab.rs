//! The same numbers as `tune::GAME`, but they can be changed while a raid runs. Only the workbench is built with this.
#![allow(unsafe_code)]
use crate::tune::{GAME, Tune};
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
    [feint_span] [feint_sight] [feint_tired] [feint_fade] [lure_time] [lure_speed]
    [cut.distance] [cut.span] [cut.safe] [hop.distance] [hop_height] [dubki.distance] [dodge_stamina] [stamina_regen]
    [slow_ticks] [slow_flow] [slow_pace] [stop_touch] [stop_grab] [finish_ticks] [finish_flow] [breath]
    [grip_start] [grip_join] [grip_rate[0]] [grip_rate[1]] [heave] [lunge] [drag_speed[0]] [drag_speed[1]] [clasp_ticks] [max_holders] [shove]
    [keep] [bait_keep] [anchor_speed] [gate_depth] [gate_gap]
    [levels[0].reaction_ticks] [levels[0].windup] [levels[0].bite] [levels[0].slip] [levels[0].punish] [levels[0].guards] [levels[0].run] [levels[0].rest]
    [levels[1].reaction_ticks] [levels[1].windup] [levels[1].bite] [levels[1].slip] [levels[1].punish] [levels[1].guards] [levels[1].run] [levels[1].rest]
    [levels[2].reaction_ticks] [levels[2].windup] [levels[2].bite] [levels[2].slip] [levels[2].punish] [levels[2].guards] [levels[2].run] [levels[2].rest]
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
