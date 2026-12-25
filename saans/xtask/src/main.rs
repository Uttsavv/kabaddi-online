//! `cargo run -p saans-xtask` builds the wasm client and folds it into one page: dist/index.html.

use anyhow::{Context, Result, ensure};
use base64::{Engine, prelude::BASE64_STANDARD};
use std::{fs, path::Path, process::Command};
use wasm_bindgen_cli_support::Bindgen;

fn main() -> Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .context("workspace root")?;
    let studio = std::env::args().any(|a| a == "--studio");
    let mut build = Command::new(env!("CARGO"));
    build.current_dir(root).args([
        "build",
        "--release",
        "-p",
        "saans-client",
        "--lib",
        "--target",
        "wasm32-unknown-unknown",
    ]);
    if studio {
        build.args(["--features", "studio"]);
    }
    ensure!(build.status()?.success(), "client build failed");

    let out = root.join("target/page");
    Bindgen::new()
        .input_path(root.join("target/wasm32-unknown-unknown/release/saans_client.wasm"))
        .no_modules(true)?
        .typescript(false)
        .generate(&out)?;
    let glue = fs::read_to_string(out.join("saans_client.js"))?;
    let wasm = BASE64_STANDARD.encode(fs::read(out.join("saans_client_bg.wasm"))?);
    let expose = if studio {
        "globalThis.saans = wasm_bindgen;"
    } else {
        ""
    };
    let app = format!(
        "{glue}\n{expose}\nconst bytes = Uint8Array.from(atob(\"{wasm}\"), c => c.charCodeAt(0));\n\
         wasm_bindgen({{ module_or_path: bytes }}).catch(e => {{ document.getElementById('boot').textContent = 'This browser could not start the game. ' + (e?.message ?? e); }});"
    );

    let mut fonts = String::new();
    for (family, weight, file, range) in [
        (
            "Yatra One",
            400,
            "yatra-one-latin-400-normal",
            "U+0000-00FF",
        ),
        (
            "Yatra One",
            400,
            "yatra-one-devanagari-400-normal",
            "U+0900-097F,U+200C-200D,U+25CC",
        ),
        (
            "Saira Extra Condensed",
            500,
            "saira-extra-condensed-latin-500-normal",
            "U+0000-00FF",
        ),
        (
            "Saira Extra Condensed",
            800,
            "saira-extra-condensed-latin-800-normal",
            "U+0000-00FF",
        ),
    ] {
        let data = BASE64_STANDARD.encode(fs::read(root.join(format!("web/fonts/{file}.woff2")))?);
        fonts.push_str(&format!(
            "@font-face{{font-family:'{family}';font-weight:{weight};unicode-range:{range};src:url(data:font/woff2;base64,{data}) format('woff2')}}\n"
        ));
    }
    let page = fs::read_to_string(root.join("web/index.html"))?
        .replace("/*FONTS*/", &fonts)
        .replace("/*APP*/", &app);
    fs::create_dir_all(root.join("dist"))?;
    fs::write(root.join("dist/index.html"), &page)?;
    println!("dist/index.html {} KB", page.len() / 1024);
    Ok(())
}
