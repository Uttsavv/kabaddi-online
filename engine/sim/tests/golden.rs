//! One scripted match with known answers. test/game.test.mjs plays the same one in the shipped WebAssembly, so the page,
//! the server and the committed `engine.wasm` can never disagree. `GOLDEN=write cargo test --test golden` records new answers.
use kabaddi_sim::{codec, *};
use std::fmt::Write;

const PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../golden.json");

fn hash(bytes: &[u8]) -> u32 {
    bytes.iter().fold(0x811c_9dc5, |h, b| (h ^ u32::from(*b)).wrapping_mul(0x0100_0193))
}
/// Presses and sticks from a tiny generator that JavaScript can repeat exactly.
fn script(n: &mut u32) -> Input {
    *n = n.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    let b = n.to_le_bytes();
    let part = |v: u8| f32::from(v % 5) * 0.5 - 1.0;
    Input { stick: V::new(part(b[1]), part(b[2])).capped(1.0), press: if b[3] < 40 { 1 << (b[3] % 4) } else { 0 }, aim: -1 }
}

#[test]
fn golden_match() {
    let stats = core::array::from_fn(|i| {
        let v = 50 + 3 * i as u8;
        Stats { spd: v, str: v + 1, rch: v + 2, agi: v + 3, tkl: v + 4 }
    });
    let mut cfg = Config { seed: 77, per_half: 2, raid_time: 20.0, target: 9, golden: true, drill: Drill::None, first: 1, level: [1, 3], on: [7, 6], stats };
    let seats = [Seat { id: 0, team: 0, slot: 0 }, Seat { id: 5, team: 1, slot: 0 }];
    let mut w = codec::Writer(Vec::new());
    codec::config(&mut w, &mut cfg);
    let mut m = Match::new(cfg, &seats);
    let mut n = 1;
    let mut out = format!("{{\"config\":{:?},\"marks\":[", w.0);
    for tick in 1..=6000 {
        let mut inputs = [Input { aim: -1, ..Default::default() }; SEATS];
        for s in seats {
            inputs[s.id as usize] = script(&mut n);
        }
        m.step(&inputs, true);
        if tick % 500 == 0 {
            write!(out, "{}{}", if tick > 500 { "," } else { "" }, hash(&codec::encode(&m))).unwrap();
        }
    }
    out.push_str("]}\n");
    if std::env::var_os("GOLDEN").is_some() {
        std::fs::write(PATH, &out).unwrap();
    }
    assert_eq!(std::fs::read_to_string(PATH).unwrap(), out, "play changed: record it with GOLDEN=write, then `npm run build:engine`");
}
