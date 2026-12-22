//! Fills a running server with full rooms and says what they cost it: `load <port> <server pid> <rooms> <seconds>`.
use futures_util::{SinkExt, StreamExt};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::time::Duration;
use super_server::abi::PROTOCOL;
use super_server::talk::{ANY, Ask, FRAME, Move, Moves, Tell, WATCH};
use tokio::sync::watch;
use tokio::time::{Instant, MissedTickBehavior, interval, sleep};
use tokio_tungstenite::{connect_async, tungstenite::Message};

#[derive(Default)]
struct Count {
    down: AtomicU64,
    frames: AtomicU64,
    up: AtomicU64,
    lines: AtomicU64,
    playing: AtomicU64,
    /// Frames by how many ms after the last one they came.
    gaps: [AtomicU64; 32],
}

fn cpu(pid: u32) -> f64 {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).expect("the server is running");
    let after: Vec<&str> = stat.rsplit(')').next().unwrap_or_default().split_whitespace().collect();
    (after[11].parse::<f64>().unwrap_or(0.0) + after[12].parse::<f64>().unwrap_or(0.0)) / 100.0
}
fn memory(pid: u32) -> f64 {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).expect("the server is running");
    let line = status.lines().find(|l| l.starts_with("VmRSS")).unwrap_or_default().to_owned();
    line.split_whitespace().nth(1).and_then(|k| k.parse().ok()).unwrap_or(0.0)
}

async fn person(port: u16, i: usize, code: watch::Sender<String>, count: Arc<Count>) {
    let (line, _) = connect_async(format!("ws://127.0.0.1:{port}/play?v={}", *PROTOCOL)).await.expect("a line");
    let (mut tx, mut rx) = line.split();
    let mut say = async |b: Vec<u8>| tx.send(Message::Binary(b.into())).await.expect("the server listens");
    let name = format!("P{i}");
    if i == 0 {
        say(Ask::Create { name, open: false }.encode()).await;
    } else {
        let code = code.subscribe().wait_for(|c| !c.is_empty()).await.expect("a code").clone();
        say(Ask::Join { code, name, side: if i < 14 { ANY } else { WATCH } }.encode()).await;
    }
    let mut clock = interval(Duration::from_micros(33_333));
    clock.set_missed_tick_behavior(MissedTickBehavior::Burst);
    let (mut tick, mut started) = (0u32, false);
    let mut last = Instant::now();
    loop {
        tokio::select! {
            m = rx.next() => {
                let Some(Ok(Message::Binary(b))) = m else { return };
                count.down.fetch_add(b.len() as u64, Relaxed);
                if b[0] == FRAME {
                    count.frames.fetch_add(1, Relaxed);
                    count.gaps[(last.elapsed().as_millis() as usize / 4).min(31)].fetch_add(1, Relaxed);
                    last = Instant::now();
                    if !started {
                        (started, tick) = (true, 6);
                        count.playing.fetch_add(1, Relaxed);
                        clock.reset();
                    }
                    continue;
                }
                match Tell::decode(&b) {
                    Some(Tell::Welcome { code: c, .. }) => {
                        code.send_if_modified(|v| v.is_empty() && { *v = c; true });
                        say(Ask::Ready { on: true }.encode()).await;
                    }
                    Some(Tell::Room { people, playing: false, .. }) if i == 0 && !started && people.iter().filter(|p| p.ready).count() >= 14 => say(Ask::Start {}.encode()).await,
                    Some(Tell::No { why }) => panic!("refused: {why}"),
                    _ => {}
                }
            }
            _ = clock.tick() => {
                if !started {
                    if tick % 60 == 0 { say(Ask::Ping { at: 0 }.encode()).await; }
                    tick += 1;
                    continue;
                }
                let a = tick as f32 / 37.0 + i as f32;
                let m = Move { x: (a.sin() * 120.0) as i8, z: (a.cos() * 120.0) as i8, buttons: (tick % 90 < 2) as u8 };
                let b = Moves::new(tick, &[m, m]).encode();
                tick += 2;
                count.up.fetch_add(b.len() as u64, Relaxed);
                count.lines.fetch_add(1, Relaxed);
                say(b).await;
            }
        }
    }
}

#[tokio::main]
async fn main() {
    let args: Vec<u32> = std::env::args().skip(1).filter_map(|a| a.parse().ok()).collect();
    let [port, pid, rooms, seconds] = args[..] else { panic!("load <port> <server pid> <rooms> <seconds>") };
    let count = Arc::new(Count::default());
    let before = memory(pid);
    let people = 14 * rooms as u64;
    for _ in 0..rooms {
        let (code, _) = watch::channel(String::new());
        for i in 0..14 {
            tokio::spawn(person(port as u16, i, code.clone(), count.clone()));
        }
        sleep(Duration::from_millis(8)).await;
    }
    while count.playing.load(Relaxed) < people {
        sleep(Duration::from_millis(50)).await;
    }
    sleep(Duration::from_secs(4)).await;
    let read = || [&count.down, &count.frames, &count.up, &count.lines].map(|c| c.load(Relaxed) as f64);
    count.gaps.iter().for_each(|g| g.store(0, Relaxed));
    let (used, was) = (cpu(pid), read());
    sleep(Duration::from_secs(seconds as u64)).await;
    let spent = cpu(pid) - used;
    let now = read();
    let each = |i: usize| (now[i] - was[i]) / people as f64 / seconds as f64;
    let kb = (memory(pid) - before) / rooms as f64;
    println!("{rooms} rooms, {people} people");
    println!("down {:.0} B/s in {:.1} frames/s, up {:.0} B/s in {:.1} messages/s, for each person, before TCP and WebSocket headers", each(0), each(1), each(2), each(3));
    let gaps: Vec<u64> = count.gaps.iter().map(|g| g.load(Relaxed)).collect();
    let within = |share: f64| {
        gaps.iter()
            .scan(0, |sum, g| {
                *sum += g;
                Some(*sum)
            })
            .position(|sum| sum as f64 >= share * gaps.iter().sum::<u64>() as f64)
            .map_or(128, |i| i * 4 + 4)
    };
    println!("99% of frames within {} ms of the last, 99.9% within {} ms", within(0.99), within(0.999));
    println!("server {:.1}% of one core, {:.3}% for each room; {kb:.0} KB for each room", spent / seconds as f64 * 100.0, spent / seconds as f64 * 100.0 / rooms as f64);
}
