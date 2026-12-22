//! Real sockets, real clocks: what two phones would see.
use futures_util::{SinkExt, StreamExt};
use kabaddi_server::{Config, serve};
use kabaddi_sim::{Match, Phase, Seat, codec};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

struct Phone {
    ws: WebSocketStream<MaybeTlsStream<TcpStream>>,
    seq: u16,
}
async fn open_server() -> String {
    open_with(Config::default()).await
}
async fn open_with(config: Config) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = format!("ws://{}/play", l.local_addr().unwrap());
    tokio::spawn(serve(l, config));
    at
}
impl Phone {
    async fn new(at: &str, name: &str) -> Phone {
        let mut p = Phone { ws: connect_async(at).await.unwrap().0, seq: 0 };
        p.say(json!({"t": "hello", "name": name})).await;
        p
    }
    async fn say(&mut self, v: Value) {
        self.ws.send(Message::text(v.to_string())).await.unwrap();
    }
    async fn next(&mut self) -> Option<Message> {
        timeout(Duration::from_secs(3), self.ws.next()).await.ok()??.ok()
    }
    async fn hear(&mut self, t: &str) -> Value {
        while let Some(m) = self.next().await {
            if let Message::Text(s) = m {
                let v: Value = serde_json::from_str(&s).unwrap();
                if v["t"] == t {
                    return v;
                }
            }
        }
        panic!("never heard {t}");
    }
    async fn snapshot(&mut self) -> (u16, Vec<u8>) {
        loop {
            if let Message::Binary(b) = self.next().await.expect("a snapshot") {
                return (u16::from_le_bytes([b[0], b[1]]), b[2..].to_vec());
            }
        }
    }
    async fn play(&mut self, x: i8, press: u8, ticks: u8) {
        let mut b = self.seq.to_le_bytes().to_vec();
        self.seq += u16::from(ticks);
        for _ in 0..ticks {
            b.extend([x as u8, 0, press, 255]);
        }
        self.ws.send(Message::binary(b)).await.unwrap();
    }
}
fn begin(v: &Value) -> Match {
    let bytes: Vec<u8> = serde_json::from_value(v["config"].clone()).unwrap();
    let mut cfg = kabaddi_sim::Config::default();
    codec::config(&mut codec::Reader::new(&bytes), &mut cfg);
    let seats: Vec<[u8; 3]> = serde_json::from_value(v["seats"].clone()).unwrap();
    assert_eq!(cfg.seed, 0, "the seed never leaves the server");
    Match::new(cfg, &seats.iter().map(|&[id, team, slot]| Seat { id, team, slot }).collect::<Vec<_>>())
}

#[tokio::test]
async fn two_people_meet_and_play() {
    let at = open_server().await;
    let (mut a, mut b) = (Phone::new(&at, "Asha").await, Phone::new(&at, "Ravi<b>").await);
    a.say(json!({"t": "make", "open": false})).await;
    let room = a.hear("room").await;
    b.say(json!({"t": "join", "code": room["code"].as_str().unwrap().to_lowercase()})).await;
    let seen = b.hear("room").await;
    assert_eq!((seen["people"][1]["name"].as_str(), seen["people"][1]["team"].as_u64()), (Some("Ravib"), Some(1)));
    b.say(json!({"t": "start"})).await; // only the host can
    b.say(json!({"t": "side", "team": 0})).await;
    a.hear("room").await;
    let mut together = a.hear("room").await;
    while together["people"][1]["team"] != 0 {
        together = a.hear("room").await;
    }
    assert_eq!(together["playing"], false);
    a.say(json!({"t": "start"})).await;
    let (mut ma, mut mb) = (begin(&a.hear("begin").await), begin(&b.hear("begin").await));
    let mut acked = 0;
    for _ in 0..40 {
        a.play(100, 0, 2).await;
        b.play(-100, 0, 2).await;
        let (done, s) = a.snapshot().await;
        acked = done;
        assert!(codec::decode(&mut ma, &s));
        assert!(codec::decode(&mut mb, &b.snapshot().await.1));
    }
    assert!(acked > 20 && ma.tick.abs_diff(mb.tick) <= 6, "{acked} {} {}", ma.tick, mb.tick);
    assert_eq!(ma.phase, Phase::Intro);
}

#[tokio::test]
async fn a_dropped_player_gets_the_seat_back() {
    let at = open_server().await;
    let (mut a, mut b) = (Phone::new(&at, "A").await, Phone::new(&at, "B").await);
    a.say(json!({"t": "make", "open": true})).await;
    let code = a.hear("room").await["code"].clone();
    b.say(json!({"t": "find"})).await;
    let token = b.hear("token").await["token"].clone();
    let me = b.hear("room").await["me"].clone();
    a.say(json!({"t": "start"})).await;
    b.hear("begin").await;
    drop(b);
    while a.hear("room").await["people"].as_array().unwrap().len() != 1 {}
    let mut again = Phone::new(&at, "B").await;
    again.say(json!({"t": "back", "code": code, "token": "wrong"})).await;
    again.hear("no").await;
    again.say(json!({"t": "back", "code": code, "token": token})).await;
    assert_eq!(again.hear("begin").await["me"], me);
}

#[tokio::test]
async fn cheats_get_nowhere() {
    let at = open_server().await;
    let mut a = Phone::new(&at, "A").await;
    a.say(json!({"t": "make", "open": true})).await;
    a.hear("room").await;
    a.say(json!({"t": "start"})).await;
    let mut m = begin(&a.hear("begin").await);
    let first = {
        codec::decode(&mut m, &a.snapshot().await.1);
        m.tick
    };
    // Ten seconds of input in one breath does not make ten seconds pass.
    for _ in 0..50 {
        a.play(127, 255, 12).await;
    }
    for _ in 0..10 {
        codec::decode(&mut m, &a.snapshot().await.1);
    }
    assert!(m.tick - first < 40);
    // Nonsense ends the call and nobody else notices.
    a.ws.send(Message::text("{\"t\":\"score\",\"to\":99}")).await.unwrap();
    while let Some(Message::Binary(_) | Message::Text(_)) = a.next().await {}
    let mut b = Phone::new(&at, "B").await;
    b.say(json!({"t": "rooms"})).await;
    b.hear("rooms").await;
}

#[tokio::test]
async fn one_address_cannot_take_every_seat() {
    let at = open_server().await;
    let mut held = Vec::new();
    for _ in 0..24 {
        held.push(connect_async(&at).await.unwrap());
    }
    assert!(connect_async(&at).await.is_err());
}

/// `cargo test --release -p kabaddi-server -- --ignored --nocapture` prints what a full server costs.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "a measurement"]
async fn load() {
    let at = open_with(Config { proxied: true, ..Config::default() }).await;
    let rooms = 100;
    let mut all = Vec::new();
    for _ in 0..rooms {
        let at = at.clone();
        all.push(tokio::spawn(async move {
            let mut a = Phone::new(&at, "A").await;
            a.say(json!({"t": "make", "open": false})).await;
            a.hear("room").await;
            a.say(json!({"t": "start"})).await;
            a.hear("begin").await;
            let t = std::time::Instant::now();
            for _ in 0..240 {
                a.play(50, 0, 2).await;
                a.snapshot().await;
            }
            t.elapsed().as_secs_f32()
        }));
    }
    let mut worst = 0f32;
    for h in all {
        worst = worst.max(h.await.unwrap());
    }
    let stat = std::fs::read_to_string("/proc/self/status").unwrap();
    println!("{rooms} rooms: 8 s of play took {worst:.2} s, {}", stat.lines().find(|l| l.starts_with("VmRSS")).unwrap());
}
