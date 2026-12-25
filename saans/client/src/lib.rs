mod athlete;
mod director;
mod gfx;
mod looks;
mod sound;
mod sparks;
mod ui;

use director::Director;
use gfx::device::Result;
use gfx::renderer::Renderer;
use glam::{Vec2, vec2};
use saans_play::{Act, Bout, Event, Input, Level, Options, Phase, RaiderState, Signal, TICK};
use saans_rules::{Ending, Format, Side, Stage};
use sound::{Sound, Speaker};
use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;
use ui::{PADS, Ui, act_of};
use wasm_bindgen::convert::FromWasmAbi;
use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, HtmlElement, KeyboardEvent, PointerEvent, Window};

const LONGEST_FRAME: f32 = 0.1;
const STICK_RADIUS: f32 = 52.0;

#[derive(Clone, Copy, Debug)]
struct Settings {
    level: u32,
    length: u32,
    calm: u32,
}

struct Stick {
    pointer: i32,
    origin: Vec2,
    lean: Vec2,
}

struct App {
    window: Window,
    ui: Ui,
    renderer: Renderer,
    director: Director,
    bout: Bout,
    speaker: Option<Speaker>,
    settings: Settings,
    playing: bool,
    keys: HashSet<String>,
    stick: Option<Stick>,
    pending: Option<Act>,
    last: f64,
    spare: f32,
    heart: f32,
    drum: f32,
    drum_step: u32,
    sharpness: f32,
    slow_frames: u32,
}

type Shared = Rc<RefCell<App>>;
type FrameSlot = Rc<RefCell<Option<Closure<dyn FnMut(f64)>>>>;

fn window() -> Result<Window> {
    web_sys::window().ok_or_else(|| JsValue::from_str("no window"))
}

fn listen<E: JsCast + FromWasmAbi + 'static>(
    target: &web_sys::EventTarget,
    name: &str,
    handler: impl FnMut(E) + 'static,
) -> Result<()> {
    let closure = Closure::<dyn FnMut(E)>::new(handler);
    target.add_event_listener_with_callback(name, closure.as_ref().unchecked_ref())?;
    closure.forget();
    Ok(())
}

fn demo_options(seed: u32) -> Options {
    Options {
        level: Level::Pro,
        format: Format {
            raids_per_half: 20,
            tie_break_raids: 5,
        },
        player: None,
        seed,
    }
}

impl App {
    fn load(&self, key: &str, fallback: u32) -> u32 {
        self.window
            .local_storage()
            .ok()
            .flatten()
            .and_then(|s| s.get_item(&format!("saans-{key}")).ok().flatten())
            .and_then(|v| v.parse().ok())
            .unwrap_or(fallback)
    }

    fn choose(&mut self, key: &str, value: u32) {
        match key {
            "level" => self.settings.level = value.min(2),
            "length" => self.settings.length = value.clamp(4, 16),
            _ => self.settings.calm = value.min(1),
        }
        if let Ok(Some(store)) = self.window.local_storage() {
            // Private windows may refuse storage; the choice still holds for this visit.
            drop(store.set_item(&format!("saans-{key}"), &value.to_string()));
        }
        self.director.calm = self.settings.calm == 1;
        self.mark_choices();
    }

    fn mark_choices(&self) {
        for (key, value) in [
            ("level", self.settings.level),
            ("length", self.settings.length),
            ("effects", self.settings.calm),
        ] {
            let Ok(buttons) = self
                .ui
                .document
                .query_selector_all(&format!("#{key} button"))
            else {
                continue;
            };
            for i in 0..buttons.length() {
                if let Some(b) = buttons
                    .get(i)
                    .and_then(|n| n.dyn_into::<HtmlElement>().ok())
                {
                    let on = b.get_attribute("data-v") == Some(value.to_string());
                    drop(b.set_attribute("aria-pressed", if on { "true" } else { "false" }));
                }
            }
        }
    }

    fn seed(&self) -> u32 {
        (js_sys::Date::now() % 1e9) as u32
    }

    fn start(&mut self) {
        let raids = u16::try_from(self.settings.length / 2).unwrap_or(4);
        self.bout = Bout::new(Options {
            level: [Level::Rookie, Level::Pro, Level::Legend][self.settings.level as usize],
            format: Format {
                raids_per_half: raids,
                tie_break_raids: 5,
            },
            player: Some(Side::Home),
            seed: self.seed(),
        });
        self.playing = true;
        self.pending = None;
        self.ui.hush();
        for (sheet, on) in [
            ("#menu", false),
            ("#end", false),
            ("#help", false),
            ("#hud", true),
        ] {
            self.ui.show(sheet, on);
        }
    }

    fn menu(&mut self) {
        self.bout = Bout::new(demo_options(self.seed()));
        self.playing = false;
        for (sheet, on) in [
            ("#menu", true),
            ("#end", false),
            ("#help", false),
            ("#hud", false),
        ] {
            self.ui.show(sheet, on);
        }
    }

    fn unlock_sound(&mut self) {
        if self.speaker.is_none() {
            self.speaker = Speaker::new().ok();
        }
        if let Some(speaker) = &self.speaker {
            speaker.wake();
        }
    }

    fn act(&mut self, pad: &str) {
        if !self.playing {
            return;
        }
        if matches!(self.bout.phase, Phase::Live) {
            self.pending = act_of(pad, self.bout.raid.setup.seat).or(self.pending);
        } else {
            self.bout.skip();
        }
    }

    fn key(&mut self, code: &str, down: bool) {
        if down {
            self.keys.insert(code.to_owned());
        } else {
            self.keys.remove(code);
        }
        let pad = match code {
            "Space" | "Enter" => "main",
            "KeyJ" | "KeyZ" => "low",
            "KeyK" | "KeyX" => "mid",
            "KeyL" | "KeyC" => "high",
            "KeyF" => "zone",
            _ => return,
        };
        self.ui.press(pad, down);
        if down {
            self.act(pad);
        }
    }

    fn steer(&self) -> Vec2 {
        let held =
            |codes: [&str; 2]| f32::from(u8::from(codes.iter().any(|c| self.keys.contains(*c))));
        let keys = vec2(
            held(["KeyD", "ArrowRight"]) - held(["KeyA", "ArrowLeft"]),
            held(["KeyW", "ArrowUp"]) - held(["KeyS", "ArrowDown"]),
        );
        let stick = self.stick.as_ref().map_or(Vec2::ZERO, |s| s.lean);
        let push = (keys + stick).clamp_length_max(1.0);
        let ahead = Director::heading(&self.bout);
        ahead * push.y + vec2(-ahead.y, ahead.x) * push.x
    }

    fn play(&self, sound: Sound, volume: f32, pitch: f32) {
        if let Some(speaker) = self.speaker.as_ref().filter(|_| self.playing) {
            speaker.play(sound, volume, pitch);
        }
    }

    fn react(&mut self, signal: Signal) {
        self.director.react(signal, &self.bout);
        match signal {
            Signal::RaidReady => {
                self.play(Sound::Whistle, 0.35, 1.0);
                if self.bout.raid.setup.do_or_die {
                    self.ui.shout("करो या मरो");
                }
            }
            Signal::Scored => {}
            Signal::MatchOver => self.finish(),
            Signal::Raid(event) => self.react_to_raid(event),
        }
    }

    fn react_to_raid(&mut self, event: Event) {
        let mine = self.playing;
        let say = |ui: &mut Ui, words: &str| {
            if mine {
                ui.shout(words);
            }
        };
        match event {
            Event::Windup { .. } => self.play(Sound::Rim, 0.6, 1.15),
            Event::Reached { .. } => self.play(Sound::Whoosh, 0.6, 1.2),
            Event::Touched { .. } => {
                say(&mut self.ui, "छू लिया!");
                self.play(Sound::Slap, 1.0, 1.0);
                self.play(Sound::Roar, 0.45, 1.05);
            }
            Event::Dodged { .. } => {
                say(&mut self.ui, "Read!");
                self.play(Sound::Shing, 0.8, 1.0);
                self.play(Sound::Whoosh, 0.9, 0.7);
            }
            Event::Caught { .. } => {
                say(&mut self.ui, "पकड़!");
                self.play(Sound::Slam, 1.0, 1.0);
                self.play(Sound::Roar, 0.4, 0.9);
            }
            Event::PiledOn { .. } => self.play(Sound::Slam, 0.6, 1.3),
            Event::Beat { clean } => {
                self.play(if clean { Sound::Deep } else { Sound::Rim }, 0.9, 1.0);
            }
            Event::ZoneOpened => {
                say(&mut self.ui, "Zone");
                self.play(Sound::Shing, 1.0, 0.6);
                self.play(Sound::Slam, 0.7, 0.7);
            }
            Event::CrossedBonus => self.play(Sound::Shing, 0.4, 1.5),
            Event::Ended(ending) => {
                self.play(Sound::Whistle, 0.4, 1.0);
                self.play(Sound::Roar, 0.9, 1.0);
                match ending {
                    Ending::ReachedHome if self.bout.raid.touches() > 0 => {
                        self.play(Sound::Slam, 0.8, 1.1);
                    }
                    Ending::Tackled => self.play(Sound::Slam, 1.0, 0.8),
                    Ending::ReachedHome | Ending::SteppedOut | Ending::LostBreath => {}
                }
            }
            Event::CrossedBaulk
            | Event::SteppedOut { .. }
            | Event::Linked { .. }
            | Event::Winded => {}
        }
    }

    fn finish(&mut self) {
        let Stage::Finished { winner } = self.bout.game.stage() else {
            return;
        };
        if !self.playing {
            self.bout = Bout::new(demo_options(self.seed()));
            return;
        }
        let [home, away] = Side::BOTH.map(|s| self.bout.game.team(s).score);
        let title = if winner == Some(Side::Home) {
            "You win"
        } else {
            "Ember win"
        };
        self.ui.text("#end-title", title);
        self.ui
            .text("#end-text", &format!("Monsoon {home}, Ember {away}"));
        self.ui.show("#end", true);
        self.ui.show("#hud", false);
    }

    /// The dhol: sparse while prowling, driving once there is contact.
    fn score_music(&mut self, dt: f32) {
        let raid = &self.bout.raid;
        if !matches!(self.bout.phase, Phase::Live) || !self.playing {
            return;
        }
        let held = matches!(raid.raider.state, RaiderState::Held { .. });
        let (contact, clock) = (raid.contact, raid.clock);
        let pace = if held {
            saans_play::BEAT_SECONDS / 2.0
        } else if contact {
            0.145
        } else {
            0.215
        };
        self.drum -= dt * raid.time_scale.max(0.35);
        if self.drum <= 0.0 {
            self.drum += pace;
            self.drum_step = (self.drum_step + 1) % 16;
            let deep = 0b0100_1001_0100_0001_u16 >> self.drum_step & 1 == 1;
            let rim = 0b1010_0100_1010_0110_u16 >> self.drum_step & 1 == 1;
            let volume = if contact { 0.62 } else { 0.34 };
            if deep || (held && self.drum_step.is_multiple_of(2)) {
                self.play(Sound::Deep, volume, 1.0);
            }
            if rim && !held {
                self.play(
                    Sound::Rim,
                    volume * 0.4,
                    0.9 + 0.1 * (self.drum_step % 3) as f32,
                );
            }
        }
        self.heart -= dt;
        if clock < 9.0 && self.heart <= 0.0 {
            self.heart = 0.45 + clock * 0.05;
            self.play(Sound::Heart, 0.9, 1.0);
        }
    }

    fn simulate(&mut self, seconds: f32) {
        self.spare += seconds;
        while self.spare >= TICK {
            self.spare -= TICK;
            let input = Input {
                steer: if self.playing {
                    self.steer()
                } else {
                    Vec2::ZERO
                },
                act: self.pending.take(),
            };
            for signal in self.bout.step(input) {
                self.react(signal);
            }
            self.director.tick(&self.bout);
        }
    }

    fn fit(&mut self) {
        let css = |v: std::result::Result<JsValue, JsValue>| {
            v.ok().and_then(|v| v.as_f64()).unwrap_or(1.0) as f32
        };
        let (w, h) = (
            css(self.window.inner_width()),
            css(self.window.inner_height()),
        );
        let ratio = (self.window.device_pixel_ratio() as f32).min(2.0) * self.sharpness;
        self.renderer
            .resize((w * ratio).max(1.0) as u32, (h * ratio).max(1.0) as u32);
    }

    /// Lowers resolution on devices that cannot hold the frame rate.
    fn watch_pace(&mut self, dt: f32) {
        self.slow_frames = if dt > 0.024 {
            self.slow_frames + 1
        } else {
            self.slow_frames.saturating_sub(1)
        };
        if self.slow_frames > 45 && self.sharpness > 0.5 {
            self.sharpness -= 0.14;
            self.slow_frames = 0;
        }
    }

    fn frame(&mut self, now: f64) {
        let dt = (((now - self.last) / 1000.0) as f32).clamp(0.0, LONGEST_FRAME);
        self.last = now;
        self.watch_pace(dt);
        self.simulate(dt);
        self.score_music(dt);
        self.render(dt);
    }

    fn render(&mut self, dt: f32) {
        self.fit();
        let aspect = self.renderer.aspect();
        let frame = self.director.frame(&self.bout, dt, aspect);
        self.renderer.draw(
            &frame.camera,
            frame.figures,
            frame.sprites,
            &frame.air,
            frame.cut,
        );
        if self.playing {
            self.ui.refresh(&self.bout, dt);
        }
    }

    fn stick_moved(&mut self, event: &PointerEvent) {
        let at = vec2(event.client_x() as f32, event.client_y() as f32);
        let Some(stick) = self
            .stick
            .as_mut()
            .filter(|s| s.pointer == event.pointer_id())
        else {
            return;
        };
        let pull = (at - stick.origin).clamp_length_max(STICK_RADIUS);
        stick.lean = vec2(pull.x, -pull.y) / STICK_RADIUS;
        if let Some(knob) = self
            .ui
            .find("#stick i")
            .and_then(|e| e.dyn_into::<HtmlElement>().ok())
        {
            drop(knob.style().set_property(
                "transform",
                &format!("translate({}px,{}px)", pull.x, pull.y),
            ));
        }
    }

    fn stick_down(&mut self, event: &PointerEvent) {
        if event.pointer_type() == "mouse" || self.stick.is_some() || !self.playing {
            return;
        }
        let at = vec2(event.client_x() as f32, event.client_y() as f32);
        if !matches!(self.bout.phase, Phase::Live) {
            self.bout.skip();
        }
        self.stick = Some(Stick {
            pointer: event.pointer_id(),
            origin: at,
            lean: Vec2::ZERO,
        });
        if let Some(base) = self
            .ui
            .find("#stick")
            .and_then(|e| e.dyn_into::<HtmlElement>().ok())
        {
            drop(base.style().set_property("left", &format!("{}px", at.x)));
            drop(base.style().set_property("top", &format!("{}px", at.y)));
        }
        self.ui.show("#stick", true);
        self.stick_moved(event);
    }

    fn stick_up(&mut self, event: &PointerEvent) {
        if self
            .stick
            .as_ref()
            .is_some_and(|s| s.pointer == event.pointer_id())
        {
            self.stick = None;
            self.ui.show("#stick", false);
        }
    }
}

fn wire(app: &Shared) -> Result<()> {
    let window = window()?;
    let document = app.borrow().ui.document.clone();
    for (name, down) in [("keydown", true), ("keyup", false)] {
        let app = app.clone();
        listen(&window, name, move |e: KeyboardEvent| {
            let mut app = app.borrow_mut();
            if app.playing && (e.code() == "Space" || e.code().starts_with("Arrow")) {
                e.prevent_default();
            }
            if !(down && e.repeat()) {
                app.unlock_sound();
                app.key(&e.code(), down);
            }
        })?;
    }
    let shared = app.clone();
    listen(&window, "blur", move |_: web_sys::Event| {
        let mut app = shared.borrow_mut();
        app.keys.clear();
        app.stick = None;
        app.ui.show("#stick", false);
    })?;

    let find = |id: &str| {
        document
            .get_element_by_id(id)
            .ok_or_else(|| JsValue::from_str(id))
    };
    for pad in PADS {
        for (name, down) in [
            ("pointerdown", true),
            ("pointerup", false),
            ("pointercancel", false),
            ("pointerleave", false),
        ] {
            let app = app.clone();
            listen(find(pad)?.as_ref(), name, move |e: PointerEvent| {
                let mut app = app.borrow_mut();
                e.prevent_default();
                e.stop_propagation();
                app.ui.press(pad, down);
                if down {
                    app.unlock_sound();
                    app.act(pad);
                }
            })?;
        }
    }
    let view = find("view")?;
    let shared = app.clone();
    listen(view.as_ref(), "pointerdown", move |e: PointerEvent| {
        shared.borrow_mut().stick_down(&e);
    })?;
    let shared = app.clone();
    listen(&window, "pointermove", move |e: PointerEvent| {
        shared.borrow_mut().stick_moved(&e)
    })?;
    for name in ["pointerup", "pointercancel"] {
        let shared = app.clone();
        listen(&window, name, move |e: PointerEvent| {
            shared.borrow_mut().stick_up(&e)
        })?;
    }

    let on_click = |id: &str, action: fn(&mut App)| -> Result<()> {
        let app = app.clone();
        listen(find(id)?.as_ref(), "click", move |_: web_sys::Event| {
            let mut app = app.borrow_mut();
            app.unlock_sound();
            action(&mut app);
        })
    };
    on_click("play", App::start)?;
    on_click("again", App::start)?;
    on_click("to-menu", App::menu)?;
    on_click("pause", App::menu)?;
    on_click("open-help", |app| app.ui.show("#help", true))?;
    on_click("close-help", |app| app.ui.show("#help", false))?;
    for key in ["level", "length", "effects"] {
        let app = app.clone();
        listen(find(key)?.as_ref(), "click", move |e: web_sys::Event| {
            let value = e
                .target()
                .and_then(|t| t.dyn_into::<HtmlElement>().ok())
                .and_then(|t| t.get_attribute("data-v"))
                .and_then(|v| v.parse().ok());
            if let Some(value) = value {
                app.borrow_mut().choose(key, value);
            }
        })?;
    }
    Ok(())
}

fn animate(app: Shared) -> Result<()> {
    let slot: FrameSlot = Rc::new(RefCell::new(None));
    let again = slot.clone();
    *slot.borrow_mut() = Some(Closure::new(move |now: f64| {
        app.borrow_mut().frame(now);
        if let (Ok(window), Some(next)) = (window(), again.borrow().as_ref()) {
            drop(window.request_animation_frame(next.as_ref().unchecked_ref()));
        }
    }));
    if let Some(first) = slot.borrow().as_ref() {
        window()?.request_animation_frame(first.as_ref().unchecked_ref())?;
    }
    Ok(())
}

fn build() -> Result<Shared> {
    let window = window()?;
    let document = window.document().ok_or("no document")?;
    let canvas: HtmlCanvasElement = document
        .get_element_by_id("view")
        .ok_or("no canvas")?
        .dyn_into()?;
    let coarse = window
        .match_media("(pointer: coarse)")?
        .is_some_and(|m| m.matches());
    let calm = window
        .match_media("(prefers-reduced-motion: reduce)")?
        .is_some_and(|m| m.matches());
    if coarse && let Some(root) = document.document_element() {
        root.set_class_name("touch");
    }
    let renderer = Renderer::new(&document, canvas, coarse)?;
    let mut ui = Ui::new(document);
    ui.build()?;
    ui.text("#rest", if coarse { "" } else { "WASD to move" });
    let seed = (js_sys::Date::now() % 1e9) as u32;
    let mut app = App {
        window,
        ui,
        renderer,
        director: Director::new(),
        bout: Bout::new(demo_options(seed)),
        speaker: None,
        settings: Settings {
            level: 0,
            length: 8,
            calm: 0,
        },
        playing: false,
        keys: HashSet::new(),
        stick: None,
        pending: None,
        last: 0.0,
        spare: 0.0,
        heart: 0.0,
        drum: 0.0,
        drum_step: 0,
        sharpness: 1.0,
        slow_frames: 0,
    };
    for (key, fallback) in [("level", 0), ("length", 8), ("effects", u32::from(calm))] {
        let value = app.load(key, fallback);
        app.choose(key, value);
    }
    app.menu();
    app.ui.show("#boot", false);
    Ok(Rc::new(RefCell::new(app)))
}

#[cfg(not(feature = "studio"))]
#[wasm_bindgen(start)]
pub async fn main() -> Result<()> {
    begin(true).await
}

async fn begin(run: bool) -> Result<()> {
    console_error_panic_hook::set_once();
    let document = window()?.document().ok_or("no document")?;
    let fonts = js_sys::Reflect::get(&document, &"fonts".into())?;
    let load: js_sys::Function = js_sys::Reflect::get(&fonts, &"load".into())?.dyn_into()?;
    for font in ["800 40px 'Saira Extra Condensed'", "40px 'Yatra One'"] {
        let promise: js_sys::Promise = load
            .call2(&fonts, &font.into(), &"कबड्डी Aa1".into())?
            .dyn_into()?;
        wasm_bindgen_futures::JsFuture::from(promise).await?;
    }
    let app = build()?;
    wire(&app)?;
    if run {
        animate(app)?;
    } else {
        #[cfg(feature = "studio")]
        studio::keep(app);
    }
    Ok(())
}

#[cfg(feature = "studio")]
mod studio;
