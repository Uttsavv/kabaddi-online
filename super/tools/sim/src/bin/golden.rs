//! Seeds and final hashes of robot and scripted matches, for check/golden.mjs to compare with wasm.
use super_sim::kinds::*;
use super_sim::world::Sim;
use super_sim_tools::{NOBODY, config, scripted};

fn main() {
    for seed in 1..=12u32 {
        let mut s = Sim::new(super_sim::Config {
            mode: Mode::Match,
            ..config(seed, Difficulty::ALL[seed as usize % 3], 7)
        });
        for t in 0..6000 {
            let mut inputs = NOBODY;
            if seed % 2 == 1 {
                inputs[0] = Some(scripted(t, 1));
                inputs[9] = Some(scripted(t, 2));
            }
            s.step(&inputs);
        }
        println!("{seed} {}", s.hash());
    }
}
