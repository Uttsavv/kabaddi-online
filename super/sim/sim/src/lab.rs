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
    [raider.forward] [raider.side] [raider.back] [raider.accel] [raider.brake] [raider.turn_run]
    [defender.forward] [defender.accel] [defender.turn_run]
    [tap_range] [tap_lunge] [tap_speed] [tap_recover_hit] [tap_recover_miss] [hand_reach] [foot_reach]
    [charge_time] [charge_speed] [dash_min] [dash_max] [dash_speed] [dash_width] [dash_steer] [dash_recover_miss]
    [step.distance] [step.span] [spin.distance] [leap.distance] [leap.height] [slide.distance] [evade_stamina] [stamina_regen]
    [phantom_ticks] [phantom_flow] [phantom_raider] [stop_tap] [stop_dash] [stop_grab] [stop_burst] [finish_ticks] [finish_flow] [charge_flow]
    [breath] [breath_tag] [charge_burn] [held_burn] [awake_burn]
    [meter_tag] [meter_phantom] [awake_time] [awake_speed] [awake_range] [awake_strength]
    [grip_start] [grip_join] [grip_rate] [pull] [heave] [drag_speed] [clasp_ticks] [max_holders]
    [last_stand] [stand_speed] [stand_windup] [stand_grip]
    [near_radius] [creep_radius] [spacing] [anger] [charge_fear]
    [levels[0].reaction_ticks] [levels[0].windup] [levels[0].coordination] [levels[0].aim_error] [levels[0].feint] [levels[0].phantom_window]
    [levels[1].reaction_ticks] [levels[1].windup] [levels[1].coordination] [levels[1].aim_error] [levels[1].feint] [levels[1].phantom_window]
    [levels[2].reaction_ticks] [levels[2].windup] [levels[2].coordination] [levels[2].aim_error] [levels[2].feint] [levels[2].phantom_window]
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
