use crate::gfx::device::Result;
use saans_play::{
    Act, BEAT_SECONDS, Bout, Dodge, Level, Phase, RaiderState, Seat, Tackle, athlete_of,
};
use saans_rules::{Headline, RAID_SECONDS, SQUAD, Side, Stage, Verdict};
use std::collections::HashMap;
use wasm_bindgen::JsCast;
use web_sys::{Document, Element, HtmlElement};

pub const PADS: [&str; 5] = ["main", "low", "mid", "high", "zone"];
const CHANT: &str = "कबड्डी";

pub struct Ui {
    pub document: Document,
    seen: HashMap<String, String>,
    shout_left: f32,
}

/// The same button always sits at the same height: feet, hips, shoulders.
pub fn act_of(pad: &str, seat: Seat) -> Option<Act> {
    let raiding = seat != Seat::Defence;
    Some(match pad {
        "main" if raiding => Act::Touch,
        "main" => Act::Chain,
        "low" if raiding => Act::Dodge(Dodge::Jump),
        "low" => Act::Tackle(Tackle::Ankle),
        "mid" if raiding => Act::Dodge(Dodge::Duck),
        "mid" => Act::Tackle(Tackle::Waist),
        "high" if raiding => Act::Dodge(Dodge::Side),
        "high" => Act::Tackle(Tackle::Dash),
        "zone" => Act::Zone,
        _ => return None,
    })
}

fn pad_for(dodge: Dodge) -> &'static str {
    match dodge {
        Dodge::Jump => "low",
        Dodge::Duck => "mid",
        Dodge::Side => "high",
    }
}

impl Ui {
    pub fn new(document: Document) -> Self {
        Ui {
            document,
            seen: HashMap::new(),
            shout_left: 0.0,
        }
    }

    pub fn find(&self, selector: &str) -> Option<Element> {
        self.document.query_selector(selector).ok().flatten()
    }

    /// Runs `change` only when `value` differs from what this key last showed.
    fn when_new(&mut self, key: &str, value: &str, change: impl FnOnce(&Element)) {
        if self.seen.get(key).is_some_and(|old| old == value) {
            return;
        }
        let selector = key.split('|').next().unwrap_or(key);
        if let Some(element) = self.find(selector) {
            change(&element);
            self.seen.insert(key.to_owned(), value.to_owned());
        }
    }

    pub fn text(&mut self, selector: &str, value: &str) {
        self.when_new(&format!("{selector}|text"), value, |e| {
            e.set_text_content(Some(value));
        });
    }

    pub fn show(&mut self, selector: &str, on: bool) {
        self.when_new(
            &format!("{selector}|show"),
            if on { "1" } else { "0" },
            |e| {
                // Toggling a boolean attribute only fails for invalid names.
                drop(e.toggle_attribute_with_force("hidden", !on));
            },
        );
    }

    pub fn class(&mut self, selector: &str, value: &str) {
        self.when_new(&format!("{selector}|class"), value, |e| {
            e.set_class_name(value)
        });
    }

    fn style(&mut self, selector: &str, property: &str, value: &str) {
        self.when_new(&format!("{selector}|{property}"), value, |e| {
            if let Some(e) = e.dyn_ref::<HtmlElement>() {
                drop(e.style().set_property(property, value));
            }
        });
    }

    fn fill(&mut self, selector: &str, share: f32) {
        self.style(
            selector,
            "transform",
            &format!("scaleX({:.3})", share.clamp(0.0, 1.0)),
        );
    }

    pub fn shout(&mut self, words: &str) {
        self.shout_left = 0.75;
        self.seen.remove("#shout|class");
        self.class("#shout", "");
        if let Some(e) = self
            .find("#shout")
            .and_then(|e| e.dyn_into::<HtmlElement>().ok())
        {
            let _ = e.offset_width();
        }
        self.text("#shout", words);
        self.class("#shout", "pop");
    }

    pub fn hush(&mut self) {
        self.shout_left = 0.0;
        self.class("#shout", "");
        self.text("#shout", "");
    }

    pub fn press(&self, pad: &str, down: bool) {
        if let Some(e) = self.find(&format!("#{pad}")) {
            drop(e.class_list().toggle_with_force("down", down));
        }
    }

    pub fn build(&mut self) -> Result<()> {
        for side in Side::BOTH {
            if let Some(dots) = self.find(&format!("#dots{}", side.index())) {
                for _ in 0..SQUAD {
                    dots.append_child(self.document.create_element("u")?.as_ref())?;
                }
            }
        }
        let line = CHANT.to_owned() + " ";
        for id in ["#chant", "#chant-left"] {
            self.text(id, line.repeat(10).trim());
        }
        Ok(())
    }

    pub fn refresh(&mut self, bout: &Bout, dt: f32) {
        let raid = &bout.raid;
        let seat = raid.setup.seat;
        self.shout_left -= dt;
        if self.shout_left <= 0.0 {
            self.hush();
        }
        for side in Side::BOTH {
            let i = side.index();
            let team = bout.game.team(side);
            self.text(&format!("#points{i}"), &team.score.to_string());
            for p in 0..SQUAD {
                let on = team.on_mat().count() > p;
                self.class(
                    &format!("#dots{i} u:nth-child({})", p + 1),
                    if on { "" } else { "out" },
                );
            }
        }
        self.text("#seconds", &format!("{:.0}", raid.clock.ceil()));
        let low = raid.clock < 8.0;
        self.class("#clock", if low { "low" } else { "" });
        self.class("#breath", if low { "low" } else { "" });
        let gone = 100.0 * (1.0 - raid.clock / RAID_SECONDS);
        self.style(
            "#chant-left",
            "clip-path",
            &format!("inset(0 {gone:.1}% 0 0)"),
        );
        let left = bout.game.raids_left_in_stage();
        let stage = match bout.game.stage() {
            Stage::Half(1) => format!("1st half, {left} left"),
            Stage::Half(_) => format!("2nd half, {left} left"),
            Stage::TieBreak => format!("Tie-break, {left} left"),
            Stage::GoldenRaid => "Golden raid".to_owned(),
            Stage::Finished { .. } => "Full time".to_owned(),
        };
        self.text("#stage", &stage);
        self.flags(bout);

        let mine = match seat {
            Seat::Raider | Seat::Nobody => raid.setup.raiders,
            Seat::Defence => raid.setup.raiders.other(),
        }
        .index();
        let in_zone = raid.zone[mine] > 0.0;
        let focus = if in_zone {
            raid.zone[mine] / saans_play::ZONE_SECONDS
        } else {
            raid.focus[mine]
        };
        self.fill("#focus-fill", focus);
        self.fill("#energy-fill", raid.raider.energy);
        self.show("#focus div+div", seat == Seat::Raider);
        self.text(
            "#focus-text",
            if in_zone {
                "In the Zone"
            } else if focus >= 1.0 {
                "Zone ready"
            } else {
                "Focus"
            },
        );
        self.show("#zone", focus >= 1.0 && !in_zone);

        let names = if seat == Seat::Defence {
            ["Link", "Ankle", "Waist", "Dash"]
        } else {
            ["Touch", "Jump", "Duck", "Side"]
        };
        let live = matches!(bout.phase, Phase::Live);
        let answer = raid
            .threat()
            .filter(|_| live && seat == Seat::Raider && raid.setup.level == Level::Rookie)
            .map(|(_, tackle)| pad_for(tackle.beaten_by()));
        for (pad, name) in PADS.iter().zip(names) {
            self.text(&format!("#{pad} span"), name);
            self.class(
                &format!("#{pad}"),
                if answer == Some(*pad) { "call" } else { "" },
            );
        }
        self.show("#pads", live);
        self.show("#focus", live);
        self.struggle(bout, live, seat);
        self.card(bout);
    }

    fn flags(&mut self, bout: &Bout) {
        let raid = &bout.raid;
        let mut flags: Vec<(&str, String)> = vec![];
        if raid.setup.do_or_die {
            flags.push(("hot", "Do or die".into()));
        }
        if raid.setup.defenders.count() <= 3 {
            flags.push(("good", "Super tackle on".into()));
        }
        if raid.crossed_bonus {
            flags.push(("good", "Bonus +1".into()));
        }
        let touches = raid.touches();
        if touches > 0 && raid.ending.is_none() {
            let word = if raid.setup.seat == Seat::Defence {
                format!("{touches} touched, stop the raider")
            } else {
                format!("{touches} touched, get home")
            };
            flags.push(("", word));
        }
        let guess = raid.setup.seat == Seat::Defence
            && raid.setup.level != Level::Legend
            && raid.raider.state == RaiderState::Free
            && matches!(bout.phase, Phase::Live)
            && raid.entered;
        if guess {
            flags.push((
                "",
                match raid.raider.lean {
                    Dodge::Jump => "Standing tall, ready to jump",
                    Dodge::Duck => "Crouching, ready to duck",
                    Dodge::Side => "Swaying, ready to sidestep",
                }
                .into(),
            ));
        }
        let html: String = flags
            .iter()
            .map(|(class, text)| format!("<span class=\"{class}\">{text}</span>"))
            .collect();
        self.when_new("#flags|html", &html, |e| e.set_inner_html(&html));
    }

    fn struggle(&mut self, bout: &Bout, live: bool, seat: Seat) {
        let raid = &bout.raid;
        let held =
            live && matches!(raid.raider.state, RaiderState::Held { .. }) && seat != Seat::Nobody;
        self.show("#beat", held);
        if held {
            let phase = (raid.beat / BEAT_SECONDS).fract();
            self.style(
                "#beat-ring",
                "transform",
                &format!("scale({:.2})", 1.9 - 0.9 * phase),
            );
            self.fill("#grip-fill", raid.raider.fight);
            self.text(
                "#beat-text",
                if seat == Seat::Raider {
                    "Tap on the beat to reach the line"
                } else {
                    "Tap on the beat to hold on"
                },
            );
        }
    }

    fn card(&mut self, bout: &Bout) {
        let raid = &bout.raid;
        let (open, side, title, text) = match bout.phase {
            Phase::Intro { t } if t > 0.75 => {
                let a = athlete_of(raid.setup.raiders, raid.raider.player);
                let line = match raid.setup.seat {
                    Seat::Raider => "Your raid. Touch someone and get home.",
                    Seat::Defence => "Defend. Bring the raider down.",
                    Seat::Nobody => "",
                };
                (true, raid.setup.raiders, a.name.to_owned(), line.to_owned())
            }
            Phase::Aftermath { t, verdict } if t > 0.9 => {
                let won = if verdict.raid_points > verdict.defence_points
                    || verdict.headline == Headline::Empty
                {
                    verdict.raiders
                } else {
                    verdict.raiders.other()
                };
                let (title, text) = describe(&verdict);
                (true, won, title, text)
            }
            Phase::Intro { .. }
            | Phase::Aftermath { .. }
            | Phase::Live
            | Phase::Finished { .. } => (false, Side::Home, String::new(), String::new()),
        };
        self.show("#card", open);
        if open {
            self.class("#card", if side == Side::Home { "home" } else { "away" });
            self.text("#card h2", &title);
            self.text("#card p", &text);
        }
    }
}

fn describe(v: &Verdict) -> (String, String) {
    let title = match v.headline {
        Headline::Touch if v.raid_points == 1 => "Touch point",
        Headline::Touch => "Two points",
        Headline::BonusOnly => "Bonus point",
        Headline::SuperRaid => "Super raid",
        Headline::Tackle => "Tackled",
        Headline::SuperTackle => "Super tackle",
        Headline::RaiderOut => "Raider out",
        Headline::Empty => "Empty raid",
        Headline::DoOrDieFailed => "Do or die lost",
        Headline::NoBaulk => "Never crossed the baulk line",
    };
    let mut parts = vec![];
    let points = |n: u32| {
        if n == 1 {
            "1 point".to_owned()
        } else {
            format!("{n} points")
        }
    };
    let raiders = saans_play::TEAM_NAMES[v.raiders.index()];
    let defenders = saans_play::TEAM_NAMES[v.raiders.other().index()];
    if v.raid_points > 0 {
        let bonus = if v.bonus { " with the bonus" } else { "" };
        parts.push(format!("{raiders} take {}{bonus}.", points(v.raid_points)));
    }
    if v.defence_points > 0 {
        parts.push(format!("{defenders} take {}.", points(v.defence_points)));
    }
    if let Some(side) = v.all_out {
        parts.push(format!(
            "All out! {} get 2 more and {} come back with seven.",
            saans_play::TEAM_NAMES[side.other().index()],
            saans_play::TEAM_NAMES[side.index()]
        ));
    }
    for side in Side::BOTH {
        let back = v.revived[side.index()].count();
        if back > 0 {
            parts.push(format!(
                "{back} back in for {}.",
                saans_play::TEAM_NAMES[side.index()]
            ));
        }
    }
    if parts.is_empty() {
        parts.push("No points. Two in a row makes the next do or die.".into());
    }
    (title.to_owned(), parts.join(" "))
}
