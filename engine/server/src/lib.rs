//! The referee. People send a stick and buttons, this decides everything else and tells everyone what happened.
mod guard;
mod lobby;
mod room;
mod talk;
mod web;

pub use web::{Config, serve};
