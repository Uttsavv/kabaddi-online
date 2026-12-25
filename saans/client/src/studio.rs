//! Steps the real game by hand, so a test can film it without waiting for real time.

use super::{App, Shared, begin};
use crate::gfx::device::Result;
use saans_play::{Input, Phase, RaiderState};
use saans_rules::Side;
use std::cell::RefCell;
use wasm_bindgen::prelude::*;

thread_local! {
    static APP: RefCell<Option<Shared>> = const { RefCell::new(None) };
}

pub fn keep(app: Shared) {
    APP.with(|slot| *slot.borrow_mut() = Some(app));
}

fn with<T>(action: impl FnOnce(&mut App) -> T) -> Option<T> {
    APP.with(|slot| {
        slot.borrow()
            .as_ref()
            .map(|app| action(&mut app.borrow_mut()))
    })
}

#[wasm_bindgen]
pub async fn studio_open() -> Result<()> {
    begin(false).await
}

#[wasm_bindgen]
pub fn studio_step(seconds: f32) {
    with(|app| {
        app.simulate(seconds);
        app.render(seconds);
    });
}

#[wasm_bindgen]
pub fn studio_seed(seed: u32) {
    with(|app| {
        let mut options = app.bout.options;
        options.seed = seed;
        app.bout = saans_play::Bout::new(options);
    });
}

#[wasm_bindgen]
pub fn studio_state() -> String {
    with(|app| {
        let raid = &app.bout.raid;
        let phase = match app.bout.phase {
            Phase::Intro { .. } => "intro",
            Phase::Live => "live",
            Phase::Aftermath { .. } => "aftermath",
            Phase::Finished { .. } => "finished",
        };
        let threat = raid
            .threat()
            .map_or_else(|| "none".to_owned(), |(_, t)| format!("{t:?}"));
        let held = matches!(raid.raider.state, RaiderState::Held { .. });
        format!(
            r#"{{"phase":"{phase}","seat":"{:?}","x":{},"z":{},"clock":{},"threat":"{threat}","held":{held},"touches":{},"beat":{},"scale":{},"score":[{},{}]}}"#,
            raid.setup.seat,
            raid.raider.pos.x,
            raid.raider.pos.y,
            raid.clock,
            raid.touches(),
            raid.beat_error(),
            raid.time_scale,
            app.bout.game.team(Side::Home).score,
            app.bout.game.team(Side::Away).score,
        )
    })
    .unwrap_or_default()
}

/// Runs the simulation without drawing.
#[wasm_bindgen]
pub fn studio_skip(ticks: u32) {
    with(|app| {
        for _ in 0..ticks {
            for signal in app.bout.step(Input::default()) {
                app.react(signal);
            }
            app.director.tick(&app.bout);
        }
    });
}

/// Pins the camera around a figure: 0 is the raider, 1.. are the defenders.
#[wasm_bindgen]
pub fn studio_look(figure: usize, angle: f32, height: f32, distance: f32, aim: f32, fov: f32) {
    with(|app| {
        app.director.view = app
            .director
            .anchor(figure)
            .map(|at| crate::gfx::renderer::Camera {
                eye: at + glam::vec3(angle.sin() * distance, height, angle.cos() * distance),
                target: at + glam::Vec3::Y * aim,
                fov,
                roll: 0.0,
                shift: 0.0,
            });
    });
}

#[wasm_bindgen]
pub fn studio_free() {
    with(|app| app.director.view = None);
}
