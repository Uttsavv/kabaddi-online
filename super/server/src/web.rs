//! The front door: the page, a health check and one WebSocket for each person.
use crate::abi::PROTOCOL;
use crate::limit::Rate;
use crate::lobby::{Door, Lobby};
use crate::log::Store;
use crate::room::{In, Seat};
use crate::talk::{Ask, LONGEST, MOVES, Moves, No, Tell, clean};
use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::serve::ListenerExt;
use axum::{Router, routing::get};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::Ordering::Relaxed;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::mpsc::error::TrySendError;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep_until, timeout};
use tower_http::services::ServeDir;
use tower_http::set_header::SetResponseHeaderLayer;

#[derive(Clone, Debug)]
pub struct Config {
    pub page: Option<PathBuf>,
    /// Pages that may connect. Empty lets in only pages this server gave out itself.
    pub origins: Vec<String>,
    /// Take the address from the last hop a proxy wrote down.
    pub proxied: bool,
    pub rooms: usize,
    pub per_address: u16,
    pub logs: Option<PathBuf>,
    pub half: Option<u16>,
}

impl Default for Config {
    fn default() -> Self {
        Config { page: None, origins: Vec::new(), proxied: false, rooms: 500, per_address: 32, logs: None, half: None }
    }
}

struct Caller {
    lines: u16,
    joins: Rate,
}

#[derive(Clone)]
struct App {
    lobby: Arc<Lobby>,
    config: Arc<Config>,
    callers: Arc<Mutex<HashMap<IpAddr, Caller>>>,
}

const SILENCE: Duration = Duration::from_secs(15);
const STUCK: Duration = Duration::from_secs(5);
const PARTING: Duration = Duration::from_secs(1);
/// Messages waiting for a slow reader, about a second of them. A frame that finds no room is skipped.
const MAIL: usize = 32;

pub async fn serve(listener: tokio::net::TcpListener, config: Config) -> std::io::Result<()> {
    let store = Store::new(config.logs.clone());
    let app = App { lobby: Arc::new(Lobby::new(config.rooms, store, config.half)), callers: Arc::default(), config: Arc::new(config) };
    let mut routes = Router::new().route("/health", get(health)).route("/play", get(play));
    if let Some(page) = &app.config.page {
        let fresh = SetResponseHeaderLayer::if_not_present(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        let plain = SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
        routes = routes.fallback_service(ServeDir::new(page)).layer(fresh).layer(plain);
    }
    let listener = listener.tap_io(|tcp| _ = tcp.set_nodelay(true));
    axum::serve(listener, routes.with_state(app).into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}

async fn health(State(app): State<App>) -> Response {
    let [rooms, people, matches] = app.lobby.count();
    let [beats, late] = [&app.lobby.pulse.beats, &app.lobby.pulse.late].map(|n| n.load(Relaxed));
    ([(header::CONTENT_TYPE, "application/json")], format!("{{\"rooms\":{rooms},\"people\":{people},\"matches\":{matches},\"beats\":{beats},\"late\":{late}}}")).into_response()
}

fn welcome(config: &Config, headers: &HeaderMap) -> bool {
    let text = |name| headers.get(name).and_then(|v: &HeaderValue| v.to_str().ok());
    // Only a browser sends one, and it cannot be made to lie about it.
    let Some(origin) = headers.get(header::ORIGIN) else { return true };
    let Ok(origin) = origin.to_str() else { return false };
    if config.origins.is_empty() {
        let host = origin.split_once("://").map(|(_, h)| h);
        host.is_some() && host == text(header::HOST)
    } else {
        config.origins.iter().any(|o| o == origin)
    }
}

fn address(config: &Config, from: SocketAddr, headers: &HeaderMap) -> IpAddr {
    let told = || headers.get("x-forwarded-for")?.to_str().ok()?.rsplit(',').next()?.trim().parse().ok();
    config.proxied.then(told).flatten().unwrap_or(from.ip())
}

async fn play(
    State(app): State<App>,
    ConnectInfo(from): ConnectInfo<SocketAddr>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
    up: WebSocketUpgrade,
) -> Response {
    if !welcome(&app.config, &headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let ip = address(&app.config, from, &headers);
    let current = query.get("v").is_some_and(|v| *v == *PROTOCOL);
    {
        let mut callers = app.callers.lock().expect("callers");
        callers.retain(|_, c| c.lines > 0 || !c.joins.full());
        let c = callers.entry(ip).or_insert_with(|| Caller { lines: 0, joins: Rate::new(0.5, app.config.per_address.max(40) as f32) });
        if c.lines >= app.config.per_address {
            return StatusCode::TOO_MANY_REQUESTS.into_response();
        }
        c.lines += 1;
    }
    up.read_buffer_size(1024).write_buffer_size(0).max_write_buffer_size(1 << 16).max_message_size(LONGEST).max_frame_size(LONGEST).on_upgrade(move |socket| async move {
        if current {
            talk(socket, &app, ip).await;
        } else {
            refuse(socket, No::Version).await;
        }
        if let Some(c) = app.callers.lock().expect("callers").get_mut(&ip) {
            c.lines -= 1;
        }
    })
}

async fn refuse(mut socket: WebSocket, why: No) {
    let _ = timeout(STUCK, socket.send(Message::Binary(Tell::from(why).encode().into()))).await;
    let _ = timeout(STUCK, socket.send(Message::Close(None))).await;
    // A line closed with words still unread takes the reason down with it.
    let _ = timeout(PARTING, async { while let Some(Ok(_)) = socket.recv().await {} }).await;
}

struct Seated {
    door: Door,
    id: u8,
    visit: u64,
}

async fn talk(mut socket: WebSocket, app: &App, ip: IpAddr) {
    let (mut out, mut mail) = mpsc::channel::<Bytes>(MAIL);
    let mut seat: Option<Seated> = None;
    let (mut words, mut moves) = (Rate::new(8.0, 30.0), Rate::new(75.0, 150.0));
    let mut silent = Instant::now() + SILENCE;
    let why = loop {
        let said = tokio::select! {
            b = mail.recv() => {
                let Some(b) = b else { break None };
                if !matches!(timeout(STUCK, socket.send(Message::Binary(b))).await, Ok(Ok(()))) {
                    break None;
                }
                continue;
            }
            said = socket.recv() => said,
            () = sleep_until(silent) => break None,
        };
        let b = match said {
            Some(Ok(Message::Binary(b))) => b,
            Some(Ok(Message::Ping(_) | Message::Pong(_))) if words.ok() => continue,
            Some(Ok(Message::Close(_)) | Err(_)) | None => break None,
            _ => break Some(No::Nonsense),
        };
        silent = Instant::now() + SILENCE;
        if b.first() == Some(&MOVES) {
            if !moves.ok() {
                break Some(No::TooFast);
            }
            let Some(m) = Moves::decode(&b) else { break Some(No::Nonsense) };
            // A full inbox only loses inputs that would come too late; one that is gone took the room with it.
            if let Some(s) = &seat
                && let Err(TrySendError::Closed(_)) = s.door.try_send(In::Moves(s.id, s.visit, m))
            {
                break Some(No::Closed);
            }
            continue;
        }
        if !words.ok() {
            break Some(No::TooFast);
        }
        let Some(ask) = Ask::decode(&b) else { break Some(No::Nonsense) };
        match ask {
            Ask::Ping { at } => _ = out.try_send(Tell::Pong { at }.encode().into()),
            Ask::Create { .. } | Ask::Join { .. } | Ask::Quick { .. } | Ask::Back { .. } => {
                if seat.is_some() {
                    continue;
                }
                let calm = app.callers.lock().expect("callers").get_mut(&ip).is_some_and(|c| c.joins.ok());
                match if calm { enter(ask, app, &out).await } else { Err(No::TooFast) } {
                    Ok(s) => seat = Some(s),
                    Err(why) => _ = out.try_send(Tell::from(why).encode().into()),
                }
            }
            Ask::Leave {} => {
                if let Some(s) = seat.take() {
                    let _ = s.door.send(In::Ask(s.id, s.visit, ask)).await;
                    // What the room had still to say goes nowhere.
                    (out, mail) = mpsc::channel(MAIL);
                }
            }
            ask => {
                if let Some(s) = &seat {
                    let _ = s.door.try_send(In::Ask(s.id, s.visit, ask));
                }
            }
        }
    };
    if let Some(s) = seat {
        let _ = s.door.send(In::Gone(s.id, s.visit)).await;
    }
    if let Some(why) = why {
        refuse(socket, why).await;
    }
}

async fn sit(door: Door, ask: impl FnOnce(oneshot::Sender<Seat>) -> In) -> Result<Seated, No> {
    let (tx, rx) = oneshot::channel();
    door.send(ask(tx)).await.map_err(|_| No::NoRoom)?;
    let (id, visit) = rx.await.map_err(|_| No::NoRoom)??;
    Ok(Seated { door, id, visit })
}

async fn enter(ask: Ask, app: &App, out: &mpsc::Sender<Bytes>) -> Result<Seated, No> {
    let join = |door, name: &str, side| {
        let (name, out) = (clean(name), out.clone());
        sit(door, move |seat| In::Join { name, side, out, seat })
    };
    match ask {
        Ask::Create { name, open } => join(app.lobby.make(open, false).ok_or(No::Busy)?, &name, 0).await,
        Ask::Join { code, name, side } => join(app.lobby.door(&code).ok_or(No::NoRoom)?, &name, side).await,
        Ask::Quick { name, side } => {
            for door in app.lobby.open(side) {
                if let Ok(s) = join(door, &name, side).await {
                    return Ok(s);
                }
            }
            join(app.lobby.make(true, true).ok_or(No::Busy)?, &name, side).await
        }
        Ask::Back { code, token } => {
            let out = out.clone();
            sit(app.lobby.door(&code).ok_or(No::NoRoom)?, move |seat| In::Back { token, out, seat }).await
        }
        _ => Err(No::Nonsense),
    }
}
