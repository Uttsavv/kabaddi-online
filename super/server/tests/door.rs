//! Strangers at the door: any bytes, wrong pages, too many lines.
use futures_util::{SinkExt, StreamExt};
use rand::{Rng, SeedableRng, rngs::StdRng};
use std::time::Duration;
use super_server::abi::PROTOCOL;
use super_server::frame::Follower;
use super_server::talk::{Ask, Moves, No, Tell};
use super_server::web::{Config, serve};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::{Error, Message, client::IntoClientRequest};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

type Line = WebSocketStream<MaybeTlsStream<TcpStream>>;

async fn open(config: Config) -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(serve(listener, config));
    port
}
async fn call(port: u16, version: &str, origin: Option<&str>) -> Result<Line, u16> {
    let mut r = format!("ws://127.0.0.1:{port}/play?v={version}").into_client_request().unwrap();
    if let Some(o) = origin {
        r.headers_mut().insert("origin", o.parse().unwrap());
    }
    match connect_async(r).await {
        Ok((line, _)) => Ok(line),
        Err(Error::Http(r)) => Err(r.status().as_u16()),
        Err(e) => panic!("{e}"),
    }
}
async fn hear(line: &mut Line) -> Option<Tell> {
    loop {
        match timeout(Duration::from_secs(3), line.next()).await.expect("an answer")? {
            Ok(Message::Binary(b)) => return Tell::decode(&b),
            Ok(Message::Close(_)) | Err(_) => return None,
            _ => {}
        }
    }
}
fn no(why: No) -> Option<Tell> {
    Some(why.into())
}

#[tokio::test]
async fn only_our_own_page_gets_in() {
    let port = open(Config::default()).await;
    let own = format!("http://127.0.0.1:{port}");
    assert!(call(port, &PROTOCOL, Some(&own)).await.is_ok());
    for other in ["https://elsewhere.example", "null", "http://127.0.0.1:1"] {
        assert_eq!(call(port, &PROTOCOL, Some(other)).await.err(), Some(403));
    }
    assert_eq!(hear(&mut call(port, "old", None).await.unwrap()).await, no(No::Version));

    let port = open(Config { origins: vec!["https://game.example".into()], ..Config::default() }).await;
    assert!(call(port, &PROTOCOL, Some("https://game.example")).await.is_ok());
    assert_eq!(call(port, &PROTOCOL, Some(&format!("http://127.0.0.1:{port}"))).await.err(), Some(403));
}

#[tokio::test]
async fn one_address_has_only_so_many_lines() {
    let port = open(Config { per_address: 3, ..Config::default() }).await;
    let mut lines = Vec::new();
    for _ in 0..3 {
        lines.push(call(port, &PROTOCOL, None).await.unwrap());
    }
    assert_eq!(call(port, &PROTOCOL, None).await.err(), Some(429));
    lines.pop().unwrap().close(None).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(call(port, &PROTOCOL, None).await.is_ok());
}

#[tokio::test]
async fn codes_cannot_be_guessed_at_speed() {
    let port = open(Config::default()).await;
    let mut slowed = 0;
    for i in 0..60 {
        let mut line = call(port, &PROTOCOL, None).await.unwrap();
        line.send(Message::Binary(Ask::Join { code: format!("AA{i:03}"), name: String::new(), side: 3 }.encode().into())).await.unwrap();
        slowed += (hear(&mut line).await == no(No::TooFast)) as u32;
    }
    assert!(slowed > 10, "{slowed}");
}

#[tokio::test]
async fn nonsense_ends_the_line_and_nothing_else() {
    let port = open(Config { per_address: 400, half: Some(20), ..Config::default() }).await;
    let mut good = call(port, &PROTOCOL, None).await.unwrap();
    good.send(Message::Binary(Ask::Create { name: "Good".into(), open: true }.encode().into())).await.unwrap();
    let Some(Tell::Welcome { code, .. }) = hear(&mut good).await else { panic!("no welcome") };
    good.send(Message::Binary(Ask::Start {}.encode().into())).await.unwrap();

    let mut rng = StdRng::seed_from_u64(9);
    for i in 0..200 {
        let mut line = call(port, &PROTOCOL, None).await.unwrap();
        if i % 2 == 0 {
            line.send(Message::Binary(Ask::Join { code: code.clone(), name: "\u{202e}".into(), side: 2 + i % 4 / 2 }.encode().into())).await.unwrap();
        }
        for _ in 0..8 {
            let size = rng.random_range(0..if i % 5 == 0 { 4000 } else { 60 });
            let mut b: Vec<u8> = (0..size).map(|_| rng.random()).collect();
            if let Some(first) = b.first_mut() {
                *first = [rng.random_range(1..12), 32, *first][rng.random_range(0..3)];
            }
            let m = if i % 7 == 0 { Message::Text(String::from_utf8_lossy(&b).into_owned().into()) } else { Message::Binary(b.into()) };
            if line.send(m).await.is_err() {
                break;
            }
        }
    }
    let mut frames = 0;
    while frames < 60 {
        if let Some(Ok(Message::Binary(b))) = timeout(Duration::from_secs(3), good.next()).await.expect("the match goes on") {
            frames += (b[0] == 33) as u32;
        }
    }
}

#[test]
fn no_bytes_make_a_reader_panic() {
    let mut rng = StdRng::seed_from_u64(3);
    for _ in 0..200_000 {
        let mut b: Vec<u8> = (0..rng.random_range(0..90)).map(|_| rng.random()).collect();
        if let Some(first) = b.first_mut() {
            *first %= 36;
        }
        let _ = (Ask::decode(&b), Tell::decode(&b), Moves::decode(&b));
        let mut f = Follower::default();
        let _ = f.follow(&b);
        if let Some(m) = Ask::decode(&b) {
            assert_eq!(Ask::decode(&m.encode()), Some(m));
        }
    }
}
