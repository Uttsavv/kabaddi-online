#![no_std]
#![cfg_attr(not(feature = "lab"), forbid(unsafe_code))]
#![cfg_attr(feature = "lab", deny(unsafe_code))]

pub mod abi;
mod chain;
mod defender;
pub mod kinds;
#[cfg(feature = "lab")]
pub mod lab;
mod mates;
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
