//! Robots against robots: how often raids end each way. `cargo run --release --example balance -- 2 2 400`
use kabaddi_sim::*;
use std::collections::BTreeMap;

fn main() {
    let a: Vec<usize> = std::env::args().skip(1).filter_map(|v| v.parse().ok()).collect();
    let (la, lb, n) = (a.first().copied().unwrap_or(2), a.get(1).copied().unwrap_or(2), a.get(2).copied().unwrap_or(400));
    let mut c: BTreeMap<String, u32> = BTreeMap::new();
    let (mut raids, mut time, mut ticks, mut pts, mut wins) = (0u32, 0.0, 0u64, 0u32, [0u32; 3]);
    let t0 = std::time::Instant::now();
    for i in 0..n {
        let mut m = Match::new(Config { seed: i as u32 * 77 + 1, first: (i % 2) as u8, level: [la as u8, lb as u8], ..Default::default() }, &[]);
        let mut last = 0;
        while m.phase != Phase::Over {
            m.step(&[Input::default(); SEATS], true);
            ticks += 1;
            for e in m.events.iter().filter(|e| e.id > last) {
                *c.entry(match e.kind {
                    Ev::Result => format!("= {:?} {:?}", m.res.how, m.res.big),
                    Ev::Grab | Ev::Tackle | Ev::Evade => format!("{:?} {:?}", e.kind, e.k),
                    k => format!("{k:?}"),
                })
                .or_default() += 1;
                if e.kind == Ev::Result {
                    raids += 1;
                    time += 30.0 - m.left;
                }
            }
            last = m.event_id;
        }
        pts += u32::from(m.score[0]) + u32::from(m.score[1]);
        wins[(m.winner + 1) as usize] += 1;
    }
    println!(
        "raids {raids}  seconds each {:.1}  points a match {:.1}  draw/a/b {wins:?}  {:.2} us a tick",
        time / raids as f32,
        pts as f32 / n as f32,
        t0.elapsed().as_micros() as f32 / ticks as f32
    );
    for (k, v) in c {
        println!("{k:28} {:5.1}%", v as f32 * 100.0 / raids as f32);
    }
}
