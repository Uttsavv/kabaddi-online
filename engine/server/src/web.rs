//! The front door: the game page, a health check and one WebSocket per person.
use crate::guard::Rate;
use crate::lobby::Lobby;
use crate::room::{In, Out};
use crate::talk::{Ask, Tell, clean};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::{Router, routing::get};
use futures_util::{SinkExt, StreamExt};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;

#[derive(Clone, Debug, Default)]
pub struct Config {
    pub page: Option<PathBuf>,
    pub origins: Vec<String>,
    /// Behind a proxy everyone shares one address, so counting callers is the proxy's job.
    pub proxied: bool,
}
#[derive(Clone)]
struct App {
    lobby: Arc<Lobby>,
    config: Arc<Config>,
    callers: Arc<Mutex<HashMap<IpAddr, u16>>>,
}
const PER_ADDRESS: u16 = 24;
const BIGGEST: usize = 512;
const SILENCE: Duration = Duration::from_secs(20);

pub async fn serve(listener: tokio::net::TcpListener, config: Config) -> std::io::Result<()> {
    let app = App { lobby: Arc::default(), config: Arc::new(config), callers: Arc::default() };
    let routes = Router::new().route("/", get(page)).route("/live", get(live)).route("/play", get(play)).with_state(app);
    axum::serve(listener, routes.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
async fn page(State(app): State<App>) -> Response {
    let Some(p) = &app.config.page else { return StatusCode::NOT_FOUND.into_response() };
    match std::fs::read(p) {
        Ok(html) => ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CACHE_CONTROL, "public, max-age=300")], html).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}
async fn live(State(app): State<App>) -> Response {
    ([(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")], format!("{{\"kabaddi\":{}}}", app.lobby.count())).into_response()
}
async fn play(State(app): State<App>, ConnectInfo(from): ConnectInfo<SocketAddr>, headers: HeaderMap, up: WebSocketUpgrade) -> Response {
    let origin = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()).unwrap_or_default();
    if !app.config.origins.is_empty() && !app.config.origins.iter().any(|o| o == origin) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ip = from.ip();
    {
        let mut c = app.callers.lock().expect("callers");
        let n = c.entry(ip).or_default();
        if *n >= PER_ADDRESS && !app.config.proxied {
            return StatusCode::TOO_MANY_REQUESTS.into_response();
        }
        *n += 1;
    }
    up.max_message_size(BIGGEST).max_frame_size(BIGGEST).on_upgrade(move |s| async move {
        talk(s, &app).await;
        let mut c = app.callers.lock().expect("callers");
        if let Some(n) = c.get_mut(&ip) {
            *n -= 1;
            if *n == 0 {
                c.remove(&ip);
            }
        }
    })
}

struct Seated {
    room: mpsc::Sender<In>,
    id: u8,
    visit: u64,
}
async fn talk(socket: WebSocket, app: &App) {
    let (mut tx, mut rx) = socket.split();
    let (out, mut mail) = mpsc::channel::<Out>(64);
    let writer = tokio::spawn(async move {
        while let Some(m) = mail.recv().await {
            let m = match m {
                Out::Say(t) => Message::Text(serde_json::to_string(&t).unwrap_or_default().into()),
                Out::Play(bytes, done) => {
                    let mut b = Vec::with_capacity(bytes.len() + 2);
                    b.extend(done.to_le_bytes());
                    b.extend(&*bytes);
                    Message::Binary(b.into())
                }
            };
            if tx.send(m).await.is_err() {
                return;
            }
        }
        let _ = tx.close().await;
    });
    let mut name = String::from("Player");
    let mut seat: Option<Seated> = None;
    let (mut words, mut moves) = (Rate::new(4.0, 16.0), Rate::new(75.0, 90.0));
    while let Ok(Some(Ok(m))) = timeout(SILENCE, rx.next()).await {
        match m {
            Message::Binary(b) => {
                if !moves.ok() {
                    break;
                }
                if let Some(s) = &seat {
                    let _ = s.room.try_send(In::Play(s.id, s.visit, b.to_vec()));
                }
            }
            Message::Text(t) => {
                if !words.ok() {
                    break;
                }
                let Ok(ask) = serde_json::from_str::<Ask>(&t) else { break };
                answer(ask, app, &out, &mut name, &mut seat).await;
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    if let Some(s) = seat {
        let _ = s.room.send(In::Gone(s.id, s.visit)).await;
    }
    drop(out);
    let _ = timeout(Duration::from_secs(2), writer).await;
}

async fn sit(room: mpsc::Sender<In>, ask: impl FnOnce(oneshot::Sender<Option<(u8, u64)>>) -> In) -> Option<Seated> {
    let (tx, rx) = oneshot::channel();
    room.send(ask(tx)).await.ok()?;
    let (id, visit) = rx.await.ok()??;
    Some(Seated { room, id, visit })
}
async fn answer(ask: Ask, app: &App, out: &mpsc::Sender<Out>, name: &mut String, seat: &mut Option<Seated>) {
    let say = |t| {
        let _ = out.try_send(Out::Say(t));
    };
    let join = |room, name: &str| {
        let (name, out) = (name.to_owned(), out.clone());
        sit(room, move |seat| In::Join { name, out, seat })
    };
    match ask {
        Ask::Hello { name: n } => *name = clean(&n),
        Ask::Rooms => say(Tell::Rooms { rooms: app.lobby.open() }),
        Ask::Make { .. } | Ask::Find | Ask::Join { .. } | Ask::Back { .. } if seat.is_some() => {}
        Ask::Make { open } => match app.lobby.make(open) {
            Some((_, room)) => *seat = join(room, name).await,
            None => say(Tell::No { say: "The server is full. Try again soon." }),
        },
        Ask::Find => {
            for l in app.lobby.open() {
                if let Some(room) = app.lobby.door(&l.code) {
                    *seat = join(room, name).await;
                }
                if seat.is_some() {
                    return;
                }
            }
            if let Some((_, room)) = app.lobby.make(true) {
                *seat = join(room, name).await;
            }
        }
        Ask::Join { code } => {
            if let Some(room) = app.lobby.door(&code) {
                *seat = join(room, name).await;
            }
            if seat.is_none() {
                say(Tell::No { say: "No room with that code, or it is full." });
            }
        }
        Ask::Back { code, token } => {
            if let Some(room) = app.lobby.door(&code) {
                let out = out.clone();
                *seat = sit(room, move |seat| In::Back { token, out, seat }).await;
            }
            if seat.is_none() {
                say(Tell::No { say: "That room has closed." });
            }
        }
        Ask::Leave => {
            if let Some(s) = seat.take() {
                let _ = s.room.send(In::Ask(s.id, s.visit, Ask::Leave)).await;
            }
        }
        other => {
            if let Some(s) = seat {
                let _ = s.room.try_send(In::Ask(s.id, s.visit, other));
            }
        }
    }
}
