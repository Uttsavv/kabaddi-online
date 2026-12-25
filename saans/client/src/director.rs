//! Turns the simulation into shots: who poses how, where the camera cuts, and when the world goes to ink.

use crate::athlete::acting::{self, Cue};
use crate::athlete::pose::{Animator, HandGoals};
use crate::athlete::skeleton::{Bone, Hand, Rig};
use crate::gfx::art::Mood;
use crate::gfx::fx::{Batch, Shape};
use crate::gfx::renderer::{Atmosphere, Camera, CutIn, Figure};
use crate::looks::{KITS, rgb};
use crate::sparks::Sparks;
use glam::{Vec2, Vec3, Vec4, vec2, vec3, vec4};
use saans_play::{
    Bout, DefenderState, Dodge, Event, Phase, RaiderState, Seat, Signal, TICK, Tackle,
};
use saans_rules::{Ending, SQUAD, Side, mat};

#[derive(Clone, Copy, Debug, PartialEq)]
enum Shot {
    Slip { defender: usize },
    Tag { defender: usize },
    Seized { defender: usize },
    Awaken,
    Line,
}

impl Shot {
    fn seconds(self) -> f32 {
        match self {
            Shot::Slip { .. } => 0.62,
            Shot::Tag { .. } => 0.46,
            Shot::Seized { .. } => 0.50,
            Shot::Awaken => 0.85,
            Shot::Line => 1.15,
        }
    }
}

struct Panel {
    figure: usize,
    age: f32,
    seconds: f32,
    low: bool,
}

pub struct Director {
    raider: Animator,
    defenders: Vec<Animator>,
    mates: Vec<Animator>,
    camera: Camera,
    shot: Option<(Shot, f32)>,
    panel: Option<Panel>,
    ink: f32,
    ink_hold: f32,
    paper: Vec3,
    zone: f32,
    flash: Vec4,
    shake: f32,
    hype: f32,
    clock: f32,
    speed: f32,
    mood: Mood,
    mood_hold: f32,
    pub sparks: Sparks,
    batch: Batch,
    figures: Vec<Figure>,
    pub calm: bool,
    #[cfg(feature = "studio")]
    pub view: Option<Camera>,
}

pub struct Frame<'a> {
    pub camera: Camera,
    pub figures: &'a [Figure],
    pub sprites: &'a [f32],
    pub air: Atmosphere,
    pub cut: Option<CutIn>,
}

const WHITE: Vec3 = vec3(0.985, 0.975, 0.95);
const CRIMSON: Vec3 = vec3(0.80, 0.10, 0.12);

pub fn tackle_color(tackle: Tackle) -> Vec3 {
    match tackle {
        Tackle::Ankle => rgb(0x1fe0c4),
        Tackle::Waist => rgb(0xffc21a),
        Tackle::Dash => rgb(0xff3d5a),
    }
}

fn yaw_of(facing: Vec2) -> f32 {
    facing.x.atan2(facing.y)
}

fn flat(p: Vec2, y: f32) -> Vec3 {
    vec3(p.x, y, p.y)
}

fn ease(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Director {
    pub fn new() -> Self {
        let line = |n: usize| {
            (0..n)
                .map(|i| Animator::new(0.0, i as f32 * 0.37))
                .collect()
        };
        Director {
            raider: Animator::new(0.0, 0.0),
            defenders: line(SQUAD),
            mates: line(SQUAD * 2),
            camera: Camera {
                eye: vec3(0.0, 2.0, -6.0),
                target: vec3(0.0, 1.0, 2.0),
                fov: 0.9,
                roll: 0.0,
                shift: 0.0,
            },
            shot: None,
            panel: None,
            ink: 0.0,
            ink_hold: 0.0,
            paper: WHITE,
            zone: 0.0,
            flash: Vec4::ZERO,
            shake: 0.0,
            hype: 0.3,
            clock: 0.0,
            speed: 0.0,
            mood: Mood::Calm,
            mood_hold: 0.0,
            sparks: Sparks::new(),
            batch: Batch::default(),
            figures: vec![],
            calm: false,
            #[cfg(feature = "studio")]
            view: None,
        }
    }

    #[cfg(feature = "studio")]
    pub fn anchor(&self, figure: usize) -> Option<Vec3> {
        self.figures
            .get(figure)
            .map(|f| f.rig.at(Bone::Hips).with_y(0.0))
    }

    /// Heading the player's stick is measured from.
    pub fn heading(bout: &Bout) -> Vec2 {
        match bout.raid.setup.seat {
            Seat::Raider | Seat::Nobody => vec2(0.0, 1.0),
            Seat::Defence => vec2(0.0, -1.0),
        }
    }

    fn cut_to(&mut self, shot: Shot) {
        if !self.calm {
            self.shot = Some((shot, 0.0));
        }
    }

    fn ink_for(&mut self, seconds: f32, paper: Vec3) {
        self.ink_hold = if self.calm { 0.0 } else { seconds };
        self.paper = paper;
    }

    fn feel(&mut self, mood: Mood, seconds: f32) {
        self.mood = mood;
        self.mood_hold = seconds;
    }

    fn show_panel(&mut self, figure: usize, seconds: f32, low: bool) {
        self.panel = Some(Panel {
            figure,
            age: 0.0,
            seconds,
            low,
        });
    }

    fn kick(&mut self, flash: Vec4, shake: f32) {
        self.flash = if self.calm { flash * 0.25 } else { flash };
        self.shake = if self.calm { 0.0 } else { shake };
    }

    pub fn react(&mut self, signal: Signal, bout: &Bout) {
        let raid = &bout.raid;
        let raider = flat(raid.raider.pos, 1.0);
        let ink = vec3(0.05, 0.04, 0.06);
        match signal {
            Signal::RaidReady => {
                self.shot = None;
                self.sparks.cut_trails();
                self.raider.snap(acting::prowl(0.0, Dodge::Side), 0.0);
                for (i, a) in self.defenders.iter_mut().enumerate() {
                    a.snap(acting::guard(i as f32), std::f32::consts::PI);
                }
                self.hype = 0.35;
            }
            Signal::Scored | Signal::MatchOver => self.hype = 1.0,
            Signal::Raid(event) => match event {
                Event::Dodged { defender, .. } => {
                    self.cut_to(Shot::Slip { defender });
                    self.ink_for(0.34, WHITE);
                    self.kick(vec4(1.0, 1.0, 1.0, 0.9), 0.05);
                    self.sparks.swirl(raider, vec4(0.96, 0.98, 1.0, 0.85), 7);
                    self.sparks.shatter(raider, ink, 26);
                    self.sparks.sweat(raider + Vec3::Y * 0.5, Vec3::ZERO, 14);
                    self.show_panel(0, 0.62, true);
                    self.feel(Mood::Focus, 0.8);
                    self.hype = (self.hype + 0.35).min(1.0);
                }
                Event::Touched { defender } => {
                    let at = flat(raid.defenders[defender].pos, 1.1);
                    self.cut_to(Shot::Tag { defender });
                    self.ink_for(0.20, WHITE);
                    self.kick(vec4(0.02, 0.02, 0.03, 1.0), 0.09);
                    self.sparks.shatter(at, ink, 34);
                    self.sparks
                        .sweat(at, flat(raid.raider.facing * 2.0, 0.5), 16);
                    self.feel(Mood::Shout, 0.7);
                    self.hype = (self.hype + 0.4).min(1.0);
                }
                Event::Caught { defender, .. } => {
                    self.cut_to(Shot::Seized { defender });
                    self.ink_for(0.26, CRIMSON);
                    self.kick(vec4(1.0, 0.95, 0.9, 0.95), 0.12);
                    self.sparks.shatter(raider, ink, 40);
                    self.sparks.dust(raider.with_y(0.05), Vec3::ZERO, 14);
                    self.sparks.sweat(raider, Vec3::ZERO, 16);
                    self.feel(Mood::Shock, 0.6);
                    self.hype = (self.hype + 0.5).min(1.0);
                }
                Event::PiledOn { .. } => {
                    self.kick(vec4(1.0, 1.0, 1.0, 0.25), 0.07);
                    self.sparks.dust(raider.with_y(0.05), Vec3::ZERO, 10);
                }
                Event::Beat { clean } => {
                    if clean {
                        self.kick(vec4(1.0, 0.95, 0.8, 0.18), 0.05);
                        self.sparks
                            .sweat(raider + Vec3::Y * 0.3, vec3(0.0, 0.6, -2.0), 6);
                    }
                }
                Event::Reached { .. } => {
                    self.feel(Mood::Shout, 0.3);
                    self.sparks.dust(raider.with_y(0.04), Vec3::ZERO, 4);
                }
                Event::CrossedBonus => {
                    self.kick(vec4(1.0, 0.6, 0.2, 0.35), 0.03);
                    self.sparks.dust(raider.with_y(0.04), Vec3::ZERO, 8);
                }
                Event::ZoneOpened => {
                    self.cut_to(Shot::Awaken);
                    self.kick(vec4(0.6, 0.85, 1.0, 1.0), 0.06);
                    self.sparks.swirl(
                        raider,
                        rgb(KITS[raid.setup.raiders.index()].glow).extend(0.9),
                        10,
                    );
                    self.feel(Mood::Focus, 1.2);
                }
                Event::Ended(ending) => match ending {
                    Ending::ReachedHome => {
                        self.cut_to(Shot::Line);
                        self.ink_for(if raid.touches() > 0 { 0.42 } else { 0.0 }, WHITE);
                        self.kick(vec4(1.0, 1.0, 1.0, 0.8), 0.06);
                        self.sparks
                            .dust(raider.with_y(0.05), vec3(0.0, 0.0, -3.0), 16);
                        self.sparks.shatter(raider, ink, 20);
                    }
                    Ending::Tackled => {
                        self.kick(vec4(1.0, 1.0, 1.0, 0.7), 0.14);
                        self.sparks.dust(raider.with_y(0.05), Vec3::ZERO, 26);
                    }
                    Ending::SteppedOut | Ending::LostBreath => {
                        self.kick(vec4(1.0, 0.2, 0.2, 0.4), 0.03);
                    }
                },
                Event::Windup { .. }
                | Event::CrossedBaulk
                | Event::SteppedOut { .. }
                | Event::Linked { .. }
                | Event::Winded => {}
            },
        }
    }

    /// Runs once per simulation tick so that slow motion slows bodies and particles together.
    pub fn tick(&mut self, bout: &Bout) {
        let raid = &bout.raid;
        let scale = if matches!(bout.phase, Phase::Live) {
            raid.time_scale
        } else {
            1.0
        };
        let dt = TICK * scale;
        self.clock += dt;
        self.animate(bout, dt);
        self.sparks.advance(dt);

        let r = &raid.raider;
        if matches!(bout.phase, Phase::Live)
            && matches!(r.state, RaiderState::Free)
            && r.vel.length() > 3.0
            && (self.clock * 7.0).fract() < 7.0 * dt
        {
            self.sparks
                .dust(flat(r.pos, 0.03), flat(-r.vel * 0.3, 0.2), 2);
        }
    }

    fn animate(&mut self, bout: &Bout, dt: f32) {
        let raid = &bout.raid;
        let r = &raid.raider;
        let time = raid.elapsed;
        let homeward = raid.contact && r.vel.y < -0.5;
        let mut raider_pos = r.pos;
        let mut raider_vel = r.vel;
        let mut facing = r.facing;
        let mut cue = acting::raider(r.state, r.vel.length(), time, r.lean, homeward);
        let mut after = None;
        if homeward && matches!(r.state, RaiderState::Free) {
            facing = r.vel.normalize_or(facing);
        }
        match bout.phase {
            Phase::Intro { t } => {
                raider_vel = Vec2::ZERO;
                cue = Cue {
                    pose: acting::prowl(t * 0.7, Dodge::Side),
                    ..cue
                };
            }
            Phase::Aftermath { t, .. } => {
                after = Some(t);
                let home = raid.ending == Some(Ending::ReachedHome);
                raider_vel = Vec2::ZERO;
                if home {
                    let glide = 1.6 * (1.0 - (-2.6 * t).exp());
                    raider_pos.y -= glide;
                    raider_vel = vec2(0.0, -4.1 * (-2.6 * t).exp());
                    if t > 0.75 && raid.touches() > 0 {
                        cue = Cue {
                            pose: acting::roar(t),
                            rate: 9.0,
                            walk: false,
                        };
                        facing = vec2(0.35, -1.0);
                    } else {
                        cue = Cue {
                            pose: acting::sprint(),
                            rate: 10.0,
                            walk: true,
                        };
                        facing = vec2(0.0, -1.0);
                    }
                } else if raid.ending == Some(Ending::Tackled) {
                    cue = Cue {
                        pose: acting::flat_out(),
                        rate: 9.0,
                        walk: false,
                    };
                } else {
                    cue = Cue {
                        pose: acting::wait(t, 1),
                        rate: 6.0,
                        walk: false,
                    };
                }
            }
            Phase::Live | Phase::Finished { .. } => {}
        }
        self.raider
            .advance(cue.pose, yaw_of(facing), raider_vel, cue.rate, cue.walk, dt);

        let mut goals: HandGoals = [None; 2];
        if let RaiderState::Reaching {
            target: Some(i),
            t,
            limb,
            ..
        } = r.state
        {
            let reach = ((t / limb.seconds()) * 4.0).clamp(0.0, 1.0);
            if limb == saans_play::Limb::Hand && t / limb.seconds() < 0.72 {
                let d = &raid.defenders[i];
                goals[1] = Some((flat(d.pos - r.facing * 0.10, 1.05), reach));
            }
        }
        let raider_rig = self.raider.rig(raider_pos, &goals);

        self.figures.clear();
        let zone = if raid.raider_zone() { 1.0 } else { 0.0 };
        let mood = if self.mood_hold > 0.0 {
            self.mood
        } else {
            match (r.state, after) {
                (_, Some(t)) if t > 0.7 && raid.ending == Some(Ending::ReachedHome) => {
                    if raid.touches() > 0 {
                        Mood::Shout
                    } else {
                        Mood::Calm
                    }
                }
                (RaiderState::Held { .. }, _) => Mood::Focus,
                (_, _) if raid.contact || raid.threat().is_some() => Mood::Focus,
                (_, _) => Mood::Calm,
            }
        };
        self.figures.push(Figure {
            side: raid.setup.raiders,
            player: r.player,
            rig: raider_rig,
            mood,
            aura: zone,
            near: true,
            hidden: false,
        });
        self.animate_defenders(bout, &raider_rig, dt);
        self.animate_mates(bout, dt);
        if raid.raider_zone() || r.vel.length() > 3.3 {
            self.sparks.trail([
                raider_rig.point(Bone::Head, vec3(0.035, 1.72, 0.10)),
                raider_rig.at(Bone::HandL),
                raider_rig.at(Bone::HandR),
            ]);
        } else {
            self.sparks.cut_trails();
        }
    }

    fn animate_defenders(&mut self, bout: &Bout, raider: &Rig, dt: f32) {
        let raid = &bout.raid;
        let side = raid.setup.raiders.other();
        let zone = if raid.defence_zone() { 1.0 } else { 0.0 };
        let won = matches!(
            raid.ending,
            Some(Ending::Tackled | Ending::SteppedOut | Ending::LostBreath)
        );
        for (i, d) in raid.defenders.iter().enumerate() {
            let speed = d.vel.length();
            let mut cue = acting::defender(d.state, speed, raid.elapsed + i as f32);
            let mut goals: HandGoals = [None; 2];
            let mut velocity = d.vel;
            match bout.phase {
                Phase::Aftermath { t, .. } => {
                    velocity = Vec2::ZERO;
                    if won && t > 0.9 {
                        cue = Cue {
                            pose: acting::roar(t + i as f32 * 0.3),
                            rate: 6.0,
                            walk: false,
                        };
                    } else if d.touched && !won {
                        cue = Cue {
                            pose: acting::wait(t, 1),
                            rate: 4.0,
                            walk: false,
                        };
                    }
                }
                Phase::Intro { .. } | Phase::Live | Phase::Finished { .. } => {}
            }
            if let DefenderState::Grip { tackle, .. } = d.state
                && !matches!(bout.phase, Phase::Aftermath { t, .. } if t > 0.9)
            {
                let bones = match tackle {
                    Tackle::Ankle => [Bone::ShinR, Bone::ShinR],
                    Tackle::Waist => [Bone::Hips, Bone::Hips],
                    Tackle::Dash => [Bone::Chest, Bone::Chest],
                };
                let points = acting::grip_points(tackle);
                for h in 0..2 {
                    goals[h] = Some((raider.point(bones[h], points[h]), 0.95));
                }
            }
            if let Some((partner, _)) = raid.link
                && d.ready()
                && (i == partner || i == raid.lead)
            {
                let other = if i == partner { raid.lead } else { partner };
                let between = (raid.defenders[other].pos + d.pos) * 0.5;
                let gap = between - d.pos;
                let left = gap.dot(d.facing.perp()) < 0.0;
                goals[usize::from(!left)] = Some((flat(between, 0.95), 0.9));
            }
            let a = &mut self.defenders[i];
            a.advance(cue.pose, yaw_of(d.facing), velocity, cue.rate, cue.walk, dt);
            let rig = a.rig(d.pos, &goals);
            let mood = match d.state {
                DefenderState::Broken { .. } => Mood::Shock,
                DefenderState::Lunge { .. } | DefenderState::Grip { .. } => Mood::Shout,
                DefenderState::Windup { .. } => Mood::Focus,
                DefenderState::Guard | DefenderState::Sprawl { .. } if d.touched => Mood::Shock,
                DefenderState::Guard | DefenderState::Sprawl { .. } => Mood::Calm,
            };
            self.figures.push(Figure {
                side,
                player: d.player,
                rig,
                mood,
                aura: zone,
                near: d.pos.distance(raid.raider.pos) < 2.6,
                hidden: false,
            });
        }
    }

    fn animate_mates(&mut self, bout: &Bout, dt: f32) {
        let raid = &bout.raid;
        let raiders = raid.setup.raiders;
        let cheering = matches!(bout.phase, Phase::Aftermath { t, .. } if t > 0.8)
            && raid.ending == Some(Ending::ReachedHome)
            && raid.touches() > 0;
        for side in Side::BOTH {
            let on_mat = bout.game.team(side).on_mat();
            let mut line = 0;
            for player in 0..SQUAD {
                let raiding = side == raiders;
                let playing = if raiding {
                    player == raid.raider.player
                } else {
                    raid.setup.defenders.has(player)
                };
                if playing {
                    continue;
                }
                let on_bench = !on_mat.has(player) || !raiding;
                let (pos, yaw) = if on_bench {
                    let s = if raiding { -1.0 } else { 1.0 };
                    (
                        vec2(6.4, s * (1.4 + player as f32 * 0.72)),
                        -std::f32::consts::FRAC_PI_2,
                    )
                } else {
                    let x = (line as f32 - 2.5) * 1.35;
                    line += 1;
                    (vec2(x, -4.4 - 0.5 * ((line % 2) as f32)), 0.0)
                };
                let i = side.index() * SQUAD + player;
                let pose = if cheering && raiding {
                    acting::roar(self.clock + i as f32)
                } else {
                    acting::wait(self.clock, i)
                };
                let a = &mut self.mates[i];
                a.advance(pose, yaw, Vec2::ZERO, 6.0, false, dt);
                self.figures.push(Figure {
                    side,
                    player,
                    rig: a.rig(pos, &[None; 2]),
                    mood: if cheering && raiding {
                        Mood::Shout
                    } else {
                        Mood::Calm
                    },
                    aura: 0.0,
                    near: false,
                    hidden: false,
                });
            }
        }
    }

    pub fn frame(&mut self, bout: &Bout, dt: f32, aspect: f32) -> Frame<'_> {
        self.shot = self
            .shot
            .map(|(s, t)| (s, t + dt))
            .filter(|(s, t)| *t < s.seconds());
        if let Some(panel) = &mut self.panel {
            panel.age += dt;
            if panel.age > panel.seconds {
                self.panel = None;
            }
        }
        self.mood_hold -= dt;
        self.ink_hold -= dt;
        self.ink = if self.ink_hold > 0.0 {
            1.0
        } else {
            (self.ink - dt * 7.0).max(0.0)
        };
        let zone = if bout.raid.raider_zone() || bout.raid.defence_zone() {
            1.0
        } else {
            0.0
        };
        self.zone += (zone - self.zone) * (1.0 - (-7.0 * dt).exp());
        self.flash.w = (self.flash.w - dt * 9.0).max(0.0);
        self.shake *= (-9.0 * dt).exp();
        self.hype += (0.3 - self.hype) * (1.0 - (-0.35 * dt).exp());

        let mut camera = self.aim(bout, dt, aspect);
        let jolt = vec3(
            (self.clock * 91.0).sin(),
            (self.clock * 77.0).cos(),
            (self.clock * 83.0).sin(),
        ) * self.shake;
        camera.eye += jolt * 0.6;
        camera.target += jolt;

        let raid = &bout.raid;
        let rush = ((raid.raider.vel.length() - 3.4) / 2.6).clamp(0.0, 0.55);
        let live = matches!(bout.phase, Phase::Live);
        let want = match self.shot {
            Some((Shot::Slip { .. } | Shot::Tag { .. } | Shot::Seized { .. }, _)) => 1.0,
            Some((Shot::Awaken, _)) => 0.9,
            Some((Shot::Line, _)) => 0.6,
            None if live && raid.threat().is_some() => 0.5,
            None if live => rush,
            None => 0.0,
        };
        self.speed += (want - self.speed) * (1.0 - (-14.0 * dt).exp());

        #[cfg(feature = "studio")]
        {
            camera = self.view.unwrap_or(camera);
        }
        self.clear_the_lens(&camera);
        self.paint(bout, &camera);
        let slow = 1.0 - raid.time_scale;
        let air = Atmosphere {
            ink: ease(self.ink),
            zone: self.zone,
            paper: self.paper,
            time: self.clock,
            hype: self.hype,
            raiders: raid.setup.raiders,
            bonus_line: raid
                .setup
                .bonus_line
                .filter(|_| !raid.crossed_bonus)
                .unwrap_or(0.0),
            lobby_open: raid.contact,
            speed: self.speed,
            speed_centre: vec2(0.5, 0.52),
            flash: self.flash,
            vignette: 0.42 + 0.35 * if live { slow } else { 0.0 } + 0.2 * self.zone,
        };
        let cut = self.panel.as_ref().map(|p| CutIn {
            figure: p.figure,
            open: ease(p.age / 0.10).min(ease((p.seconds - p.age) / 0.12)),
            drift: p.age / p.seconds,
            low: p.low,
        });
        Frame {
            camera,
            figures: &self.figures,
            sprites: &self.batch.data,
            air,
            cut,
        }
    }

    /// Takes anyone standing right in front of the lens out of the picture.
    fn clear_the_lens(&mut self, camera: &Camera) {
        let star = self.shot.map_or(0, |(shot, _)| match shot {
            Shot::Slip { defender } | Shot::Tag { defender } | Shot::Seized { defender } => {
                defender + 1
            }
            Shot::Awaken | Shot::Line => 0,
        });
        let sight = (camera.target - camera.eye).with_y(0.0);
        let reach = sight.length();
        let ahead = sight.normalize_or(Vec3::Z);
        for (i, figure) in self.figures.iter_mut().enumerate() {
            let to = (figure.rig.at(Bone::Hips) - camera.eye).with_y(0.0);
            let along = to.dot(ahead);
            let aside = (to - ahead * along).length();
            let blocking = along < reach * 0.72 && aside < 0.35 + along * 0.22;
            figure.hidden = i != 0 && i != star && (to.length() < 1.35 || blocking);
        }
    }

    fn aim(&mut self, bout: &Bout, dt: f32, aspect: f32) -> Camera {
        let raid = &bout.raid;
        let r = &raid.raider;
        let tall = aspect < 1.0;
        let lens = |fov: f32| if tall { (fov * 1.32).min(1.45) } else { fov };
        let far = if tall { 1.18 } else { 1.0 };
        let body = self
            .figures
            .first()
            .map_or(flat(r.pos, 0.9), |f| f.rig.at(Bone::Chest));
        let turn = self.raider.yaw;
        let ahead = vec3(turn.sin(), 0.0, turn.cos());
        let side = vec3(ahead.z, 0.0, -ahead.x);

        if let Some((shot, t)) = self.shot {
            let still = t / shot.seconds();
            let across = |i: usize| {
                let gap = flat(raid.defenders[i].pos - r.pos, 0.0).normalize_or(ahead);
                let perp = vec3(gap.z, 0.0, -gap.x);
                let toward_play = flat(Self::heading(bout), 0.0);
                (
                    gap,
                    if perp.dot(toward_play) > 0.0 {
                        -perp
                    } else {
                        perp
                    },
                )
            };
            return match shot {
                Shot::Slip { defender } => {
                    let (gap, perp) = across(defender);
                    let mid = flat(r.pos, 0.0) + gap * 0.35;
                    Camera {
                        eye: mid + perp * (2.7 - 0.5 * still) * far + gap * 0.9 + Vec3::Y * 0.42,
                        target: mid + Vec3::Y * 0.92,
                        fov: lens(0.98),
                        roll: 0.17 - 0.08 * still,
                        shift: 0.0,
                    }
                }
                Shot::Tag { defender } => {
                    let (gap, perp) = across(defender);
                    let mid = flat(r.pos, 0.0) + gap * 0.7;
                    Camera {
                        eye: mid + perp * (1.9 - 0.25 * still) * far - gap * 0.6 + Vec3::Y * 1.30,
                        target: mid + Vec3::Y * 1.05,
                        fov: lens(0.86),
                        roll: -0.14,
                        shift: 0.0,
                    }
                }
                Shot::Seized { defender } => {
                    let (gap, perp) = across(defender);
                    let mid = flat(r.pos, 0.0);
                    Camera {
                        eye: mid + perp * 1.9 * far - gap * (1.4 - 0.4 * still) + Vec3::Y * 0.50,
                        target: mid + Vec3::Y * 0.80,
                        fov: lens(0.95),
                        roll: 0.20,
                        shift: 0.0,
                    }
                }
                Shot::Awaken => Camera {
                    eye: body + ahead * (1.25 - 0.35 * still) + side * (0.55 - 0.5 * still)
                        - Vec3::Y * 0.10,
                    target: body + Vec3::Y * 0.30,
                    fov: lens(0.72),
                    roll: -0.12 + 0.12 * still,
                    shift: 0.0,
                },
                Shot::Line => {
                    let s = if r.pos.x > 0.0 { -1.0 } else { 1.0 };
                    Camera {
                        eye: vec3(r.pos.x + s * (2.7 - 0.4 * still) * far, 0.32, -1.5),
                        target: vec3(r.pos.x, 0.72, body.z * 0.7 + 0.05),
                        fov: lens(0.88),
                        roll: 0.12 * s,
                        shift: 0.0,
                    }
                }
            };
        }

        let (goal, rate, snap) = match bout.phase {
            Phase::Intro { t } => {
                let close = ease((t - 0.1) / 0.9);
                if t < 0.85 {
                    let from = flat(r.pos, 0.0);
                    (
                        Camera {
                            eye: from + vec3(0.75, 0.16 + 0.08 * close, 1.15),
                            target: from + vec3(0.0, 0.22 + 0.25 * close, 0.0),
                            fov: lens(0.80),
                            roll: 0.12,
                            shift: 0.0,
                        },
                        60.0,
                        true,
                    )
                } else if t < 1.75 {
                    let push = (t - 0.85) / 0.9;
                    let head = self.figures.first().map_or(body, |f| f.rig.at(Bone::Head));
                    (
                        Camera {
                            eye: head + vec3(0.62 - 0.25 * push, -0.05, 1.30 - 0.15 * push) * far,
                            target: head + vec3(-0.18, 0.06, 0.0),
                            fov: lens(0.62),
                            roll: -0.07,
                            shift: 0.0,
                        },
                        60.0,
                        true,
                    )
                } else {
                    (self.play_camera(bout, lens, far), 60.0, t < 1.80)
                }
            }
            Phase::Live => (self.play_camera(bout, lens, far), 7.5, false),
            Phase::Aftermath { t, .. } => {
                let spin = 0.5 + t * 0.22;
                if raid.ending == Some(Ending::ReachedHome) {
                    let focus = vec3(r.pos.x, 0.0, body.z);
                    (
                        Camera {
                            eye: focus
                                + vec3(
                                    (0.35 + spin * 0.5).sin() * 2.3,
                                    0.72,
                                    -(0.35 + spin * 0.5).cos() * 2.3,
                                ) * far,
                            target: focus + Vec3::Y * 1.18,
                            fov: lens(0.80),
                            roll: 0.08,
                            shift: 0.0,
                        },
                        60.0,
                        true,
                    )
                } else {
                    let focus = flat(r.pos, 0.45);
                    (
                        Camera {
                            eye: focus + vec3(spin.sin() * 3.1, 1.5, -spin.cos() * 3.1) * far,
                            target: focus,
                            fov: lens(0.85),
                            roll: -0.06,
                            shift: 0.0,
                        },
                        60.0,
                        t < 0.05,
                    )
                }
            }
            Phase::Finished { .. } => (
                Camera {
                    eye: vec3(
                        (self.clock * 0.1).sin() * 8.0,
                        3.2,
                        -(self.clock * 0.1).cos() * 8.0,
                    ),
                    target: vec3(0.0, 0.8, 0.0),
                    fov: lens(0.9),
                    roll: 0.0,
                    shift: 0.0,
                },
                2.0,
                false,
            ),
        };
        let goal = Camera {
            shift: if raid.setup.seat == Seat::Nobody && !tall {
                0.42
            } else {
                0.0
            },
            ..goal
        };
        let k = if snap { 1.0 } else { 1.0 - (-rate * dt).exp() };
        self.camera = Camera {
            eye: self.camera.eye.lerp(goal.eye, k),
            target: self.camera.target.lerp(goal.target, k),
            fov: self.camera.fov + (goal.fov - self.camera.fov) * k,
            roll: self.camera.roll + (goal.roll - self.camera.roll) * k,
            shift: goal.shift,
        };
        self.camera
    }

    fn play_camera(&self, bout: &Bout, lens: impl Fn(f32) -> f32, far: f32) -> Camera {
        let raid = &bout.raid;
        let r = raid.raider.pos;
        let threat = raid.threat().map(|(i, _)| raid.defenders[i].pos);
        let held = matches!(raid.raider.state, RaiderState::Held { .. });
        let tense = f32::from(u8::from(threat.is_some()));
        match raid.setup.seat {
            Seat::Nobody => Camera {
                eye: vec3(r.x * 0.7 - 2.3 * far, 1.15, r.y - 2.6 * far),
                target: vec3(r.x * 0.9 - 0.2, 0.95, r.y + 0.9),
                fov: lens(0.80),
                roll: 0.05,
                shift: 0.0,
            },
            Seat::Raider => {
                let look = threat.map_or(r + vec2(0.0, 1.9), |p| r.lerp(p, 0.55) + vec2(0.0, 0.5));
                let chased = f32::from(u8::from(raid.contact));
                let back = (3.45 - 0.6 * tense * (1.0 - chased)
                    + 0.9 * chased
                    + if held { 0.3 } else { 0.0 })
                    * far;
                Camera {
                    eye: vec3(
                        r.x * 0.86,
                        1.80 - 0.60 * tense * (1.0 - chased) + 0.95 * chased,
                        r.y - back,
                    ),
                    target: vec3(look.x * 0.95, 1.02, look.y),
                    fov: lens(0.84 + 0.04 * raid.raider.vel.length() * 0.3),
                    roll: 0.05 * tense,
                    shift: 0.0,
                }
            }
            Seat::Defence => {
                let lead = raid
                    .defenders
                    .get(raid.lead)
                    .map_or(vec2(0.0, 4.5), |d| d.pos);
                let away = (lead - r).normalize_or(vec2(0.0, 1.0));
                let away = vec2(away.x * 0.45, away.y.max(0.65)).normalize();
                let from = lead + away * 3.1 * far;
                let look = lead.lerp(r, 0.62);
                Camera {
                    eye: vec3(from.x, 1.95, from.y.min(mat::HALF_LENGTH + 3.2)),
                    target: vec3(look.x, 0.85, look.y),
                    fov: lens(0.92),
                    roll: 0.0,
                    shift: 0.0,
                }
            }
        }
    }

    fn paint(&mut self, bout: &Bout, camera: &Camera) {
        let raid = &bout.raid;
        let ahead = (camera.target - camera.eye).normalize_or(Vec3::Z);
        let right = ahead.cross(Vec3::Y).normalize_or(Vec3::X);
        self.batch.begin(right, right.cross(ahead));
        let glow = rgb(KITS[raid.setup.raiders.index()].glow);
        let trail = if raid.raider_zone() { 0.85 } else { 0.30 };
        let color = if raid.raider_zone() { glow } else { Vec3::ONE };
        self.sparks
            .paint(&mut self.batch, camera.eye, color.extend(trail));
        if !matches!(bout.phase, Phase::Live) || self.shot.is_some() {
            return;
        }
        let pulse = 0.5 + 0.5 * (self.clock * 40.0).sin();
        for (i, d) in raid.defenders.iter().enumerate() {
            let Some(figure) = self.figures.get(i + 1) else {
                continue;
            };
            if let DefenderState::Windup {
                tackle, t, seconds, ..
            } = d.state
            {
                let tint = tackle_color(tackle);
                let grow = 1.15 - 0.55 * (t / seconds);
                let height = match tackle {
                    Tackle::Ankle => 0.10,
                    Tackle::Waist => figure.rig.at(Bone::Hips).y,
                    Tackle::Dash => figure.rig.at(Bone::Neck).y,
                };
                self.batch
                    .flat(flat(d.pos, height), grow, tint.extend(0.95), Shape::Ring);
                for side in Hand::BOTH {
                    let [.., palm] = side.arm();
                    let at = figure.rig.at(palm);
                    self.batch.sprite(
                        at,
                        0.16 + 0.05 * pulse,
                        (tint * 0.8).extend(1.0),
                        Shape::Glow,
                    );
                }
            }
        }
        if raid.setup.seat == Seat::Defence
            && let Some(lead) = raid.defenders.get(raid.lead)
            && lead.ready()
        {
            let tint = rgb(KITS[raid.setup.raiders.other().index()].glow);
            self.batch
                .flat(flat(lead.pos, 0.02), 0.52, tint.extend(0.95), Shape::Ring);
        }
        if let Some((partner, _)) = raid.link
            && let Some(d) = raid.defenders.get(partner)
        {
            self.batch.flat(
                flat(d.pos, 0.02),
                0.45,
                vec4(1.0, 1.0, 1.0, 0.8),
                Shape::Ring,
            );
        }
    }
}
