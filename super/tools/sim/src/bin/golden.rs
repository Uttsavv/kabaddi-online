use super_sim::kinds::*;
use super_sim::world::{PLAYERS, Sim};
use super_sim::{Config, Input};
use super_sim_tools::scripted;

fn main() {
    for seed in 1..=12u32 {
        let mut s = Sim::new(Config {
            seed,
            difficulty: Difficulty::from_code((seed % 3) as u8),
            skill: Skill::Expert,
            mode: Mode::Match,
            defenders: 7,
            raider_slot: 0,
            raids: 0,
            powers: false,
        });
        for t in 0..6000 {
            let mut inputs: [Option<Input>; PLAYERS] = [None; PLAYERS];
            if seed % 2 == 1 {
                inputs[0] = Some(scripted(t, 1));
                inputs[9] = Some(scripted(t, 2));
            }
            s.step(&inputs);
        }
        println!("{seed} {}", s.hash());
    }
}
