use kabaddi_server::{Config, serve};
use std::{env, path::PathBuf};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port = env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080u16);
    let config = Config {
        page: env::var_os("GAME_PAGE").map(PathBuf::from),
        proxied: env::var_os("PROXIED").is_some(),
        // Comma separated. Empty lets any page connect.
        origins: env::var("ORIGINS").unwrap_or_default().split(',').filter(|s| !s.is_empty()).map(str::to_owned).collect(),
    };
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    println!("kabaddi server on {port}");
    serve(listener, config).await
}
