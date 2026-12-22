#![no_std]
#![forbid(unsafe_code)]

pub mod abi;
mod defender;
pub mod kinds;
pub mod math;
mod pile;
mod pilot;
mod raider;
mod rules;
mod sense;
mod squad;
mod step;
pub mod tune;
pub mod view;
pub mod wire;
pub mod world;

pub use kinds::*;
pub use world::{Config, Player, World};
