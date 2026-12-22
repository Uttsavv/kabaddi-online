use std::path::PathBuf;
use std::process::ExitCode;
use std::{env, fs};
use super_server::web::{Config, serve};
use super_server::{abi, log};

fn number<T: std::str::FromStr>(name: &str) -> Option<T> {
    env::var(name).ok()?.parse().ok()
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("abi") => print!("{}", abi::typescript()),
        Some("check") => {
            let mut good = true;
            for file in &args[1..] {
                match fs::read(file).map_err(|e| e.to_string()).and_then(|b| log::replay(&b)) {
                    Ok(r) => println!("{file}: {} to {} after {:.0} s, hash {:08x}, {} signals", r.score[0], r.score[1], r.ticks as f32 / 60.0, r.hash, r.signals),
                    Err(e) => {
                        println!("{file}: {e}");
                        good = false;
                    }
                }
            }
            return if good { ExitCode::SUCCESS } else { ExitCode::FAILURE };
        }
        _ => return start(),
    }
    ExitCode::SUCCESS
}

#[tokio::main]
async fn start() -> ExitCode {
    let port = number("PORT").unwrap_or(8080u16);
    let normal = Config::default();
    let config = Config {
        page: env::var_os("PAGE").map(PathBuf::from),
        origins: env::var("ORIGINS").unwrap_or_default().split(',').map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned).collect(),
        proxied: env::var_os("PROXIED").is_some(),
        rooms: number("ROOMS").unwrap_or(normal.rooms),
        per_address: number("PER_ADDRESS").unwrap_or(normal.per_address),
        logs: env::var_os("LOGS").map(PathBuf::from),
        half: number("HALF_SECONDS"),
    };
    let served = async {
        let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
        println!("listening on {}", listener.local_addr()?);
        serve(listener, config).await
    };
    match served.await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
