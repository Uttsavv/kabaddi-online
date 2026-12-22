//! Kabaddi, as plain data and one `step`. The browser runs this as WebAssembly for solo play and prediction,
//! and the server runs the same code natively as the only judge of an online match.
pub mod ai;
pub mod codec;
pub mod math;
pub mod play;
pub mod rules;
pub mod state;
pub mod tuning;
pub mod view;

pub use math::V;
pub use state::*;
