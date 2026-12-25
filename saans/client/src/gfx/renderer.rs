use super::art::{Mood, athlete_atlas, boards, floor_sign};
use super::device::{Bound, Field, Geometry, Program, Result, bytes, open, texture};
use super::fx::{Batch, Shape};
use super::stage;
use crate::athlete::sculpt::{Mesh, hair, sculpt};
use crate::athlete::skeleton::Rig;
use crate::looks::{Frame, KITS, look_of, rgb};
use glam::camera::rh::{proj::opengl::perspective, view::look_at_mat4};
use glam::{Mat4, Vec2, Vec3, Vec4, vec2, vec3, vec4};
use saans_rules::{SQUAD, Side};
use web_sys::{Document, HtmlCanvasElement, WebGl2RenderingContext as Gl, WebGlTexture};

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub eye: Vec3,
    pub target: Vec3,
    pub fov: f32,
    pub roll: f32,
    /// Slides the picture sideways, to leave room for the menu.
    pub shift: f32,
}

impl Camera {
    fn up(&self) -> Vec3 {
        let ahead = (self.target - self.eye).normalize_or(Vec3::Z);
        glam::Quat::from_axis_angle(ahead, self.roll) * Vec3::Y
    }

    pub fn matrix(&self, aspect: f32) -> Mat4 {
        Mat4::from_translation(vec3(self.shift, 0.0, 0.0))
            * perspective(self.fov, aspect, 0.08, 70.0)
            * look_at_mat4(self.eye, self.target, self.up())
    }

    fn axes(&self) -> (Vec3, Vec3) {
        let ahead = (self.target - self.eye).normalize_or(Vec3::Z);
        let right = ahead.cross(self.up()).normalize_or(Vec3::X);
        (right, right.cross(ahead))
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Figure {
    pub side: Side,
    pub player: usize,
    pub rig: Rig,
    pub mood: Mood,
    pub aura: f32,
    pub near: bool,
    pub hidden: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct Atmosphere {
    pub ink: f32,
    pub zone: f32,
    pub paper: Vec3,
    pub time: f32,
    pub hype: f32,
    pub raiders: Side,
    pub bonus_line: f32,
    pub lobby_open: bool,
    pub speed: f32,
    pub speed_centre: Vec2,
    pub flash: Vec4,
    pub vignette: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct CutIn {
    pub figure: usize,
    pub open: f32,
    pub drift: f32,
    pub low: bool,
}

struct Model {
    fine: Geometry,
    coarse: Geometry,
}

pub struct Renderer {
    gl: Gl,
    canvas: HtmlCanvasElement,
    athlete: Program,
    floor: Program,
    set: Program,
    fx: Program,
    screen: Program,
    quad: Geometry,
    stage: Geometry,
    sprites: Geometry,
    lights: Geometry,
    models: Vec<Model>,
    hair: Vec<Geometry>,
    atlases: Vec<WebGlTexture>,
    boards: WebGlTexture,
    sign: WebGlTexture,
    light_batch: Batch,
}

const FX_FIELDS: [Field; 4] = [
    Field::Floats(3),
    Field::Floats(4),
    Field::Floats(2),
    Field::Floats(1),
];

/// The key light sits over the camera's shoulder, so every cut is lit like a drawn panel.
fn key_light(camera: &Camera) -> Vec3 {
    let back = (camera.eye - camera.target)
        .with_y(0.0)
        .normalize_or(Vec3::NEG_Z);
    let right = Vec3::Y.cross(back);
    (back * 0.42 - right * 0.40 + Vec3::Y * 0.80).normalize()
}

fn upload(gl: &Gl, mesh: &Mesh) -> Result<Geometry> {
    let mut data = Vec::with_capacity(mesh.vertices.len() * 36);
    for v in &mesh.vertices {
        for f in v.pos.to_array().into_iter().chain(v.normal.to_array()) {
            data.extend(f.to_le_bytes());
        }
        data.extend(f32::from(v.cloth as u8).to_le_bytes());
        data.extend(v.bones);
        data.extend(v.weights);
    }
    Geometry::new(
        gl,
        &[
            Field::Floats(3),
            Field::Floats(3),
            Field::Floats(1),
            Field::Bytes,
            Field::Shares,
        ],
        &data,
        Some(&mesh.indices),
    )
}

fn squad_index(side: Side, player: usize) -> usize {
    side.index() * SQUAD + player
}

impl Renderer {
    pub fn new(document: &Document, canvas: HtmlCanvasElement, light: bool) -> Result<Self> {
        let gl = open(&canvas)?;
        let screen_vert = include_str!("glsl/screen.vert");
        let (fine, coarse, tile) = if light {
            (1.35, 2.0, 256)
        } else {
            (1.0, 1.7, 384)
        };
        let models = Frame::ALL
            .iter()
            .map(|frame| {
                Ok(Model {
                    fine: upload(&gl, &sculpt(frame.build(), fine))?,
                    coarse: upload(&gl, &sculpt(frame.build(), coarse))?,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let everyone = || {
            Side::BOTH
                .into_iter()
                .flat_map(|s| (0..SQUAD).map(move |p| (s, p)))
        };
        let hair = everyone()
            .map(|(s, p)| upload(&gl, &hair(look_of(s, p).style)))
            .collect::<Result<Vec<_>>>()?;
        let atlases = everyone()
            .map(|(s, p)| {
                texture(
                    &gl,
                    &athlete_atlas(document, s, p, tile)?,
                    Gl::CLAMP_TO_EDGE,
                )
            })
            .collect::<Result<Vec<_>>>()?;
        let square = [
            -1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, 1.0,
        ];
        Ok(Renderer {
            athlete: Program::new(
                &gl,
                include_str!("glsl/athlete.vert"),
                include_str!("glsl/athlete.frag"),
            )?,
            floor: Program::new(
                &gl,
                include_str!("glsl/floor.vert"),
                include_str!("glsl/floor.frag"),
            )?,
            set: Program::new(
                &gl,
                include_str!("glsl/set.vert"),
                include_str!("glsl/set.frag"),
            )?,
            fx: Program::new(
                &gl,
                include_str!("glsl/fx.vert"),
                include_str!("glsl/fx.frag"),
            )?,
            screen: Program::new(&gl, screen_vert, include_str!("glsl/screen.frag"))?,
            quad: Geometry::new(&gl, &[Field::Floats(2)], &bytes(&square), None)?,
            stage: stage::build(&gl)?,
            sprites: Geometry::new(&gl, &FX_FIELDS, &[], None)?,
            lights: Geometry::new(&gl, &FX_FIELDS, &[], None)?,
            boards: texture(&gl, &boards(document)?, Gl::REPEAT)?,
            sign: texture(&gl, &floor_sign(document)?, Gl::CLAMP_TO_EDGE)?,
            light_batch: Batch::default(),
            models,
            hair,
            atlases,
            gl,
            canvas,
        })
    }

    pub fn aspect(&self) -> f32 {
        self.canvas.width() as f32 / self.canvas.height().max(1) as f32
    }

    pub fn resize(&self, width: u32, height: u32) {
        if self.canvas.width() != width || self.canvas.height() != height {
            self.canvas.set_width(width);
            self.canvas.set_height(height);
        }
    }

    fn resolution(&self) -> Vec2 {
        vec2(self.canvas.width() as f32, self.canvas.height() as f32)
    }

    pub fn draw(
        &mut self,
        camera: &Camera,
        figures: &[Figure],
        sprites: &[f32],
        air: &Atmosphere,
        cut: Option<CutIn>,
    ) {
        let gl = self.gl.clone();
        let size = self.resolution();
        gl.viewport(0, 0, size.x as i32, size.y as i32);
        let clear = Vec3::splat(0.02).lerp(air.paper, air.ink);
        gl.clear_color(clear.x, clear.y, clear.z, 1.0);
        gl.stencil_mask(0xff);
        gl.clear(Gl::COLOR_BUFFER_BIT | Gl::DEPTH_BUFFER_BIT | Gl::STENCIL_BUFFER_BIT);
        gl.enable(Gl::DEPTH_TEST);
        gl.depth_func(Gl::LEQUAL);
        gl.blend_func(Gl::ONE, Gl::ONE_MINUS_SRC_ALPHA);
        gl.disable(Gl::BLEND);
        gl.disable(Gl::CULL_FACE);
        let vp = camera.matrix(size.x / size.y);

        self.draw_arena(&gl, camera, vp, air);
        self.draw_shadows(&gl, camera, vp, figures, air);
        for figure in figures.iter().filter(|f| !f.hidden) {
            self.draw_figure(&gl, camera, vp, figure, air.ink, air.zone, size);
        }
        self.draw_sprites(&gl, camera, vp, sprites, air);
        self.draw_overlays(&gl, air);
        if let Some(cut) = cut
            && let Some(figure) = figures.get(cut.figure)
        {
            self.draw_cut_in(&gl, figure, cut, air.time);
        }
    }

    fn draw_arena(&self, gl: &Gl, camera: &Camera, vp: Mat4, air: &Atmosphere) {
        let flip = if air.raiders == Side::Home { 1.0 } else { -1.0 };
        let golden = [vec3(0.93, 0.66, 0.24), vec3(0.88, 0.58, 0.20)];
        gl.active_texture(Gl::TEXTURE0);
        if air.ink < 0.98 {
            gl.bind_texture(Gl::TEXTURE_2D, Some(&self.boards));
            self.set
                .bind(gl)
                .mat4("u_vp", vp)
                .num("u_time", air.time)
                .num("u_hype", air.hype)
                .num("u_ink", air.ink)
                .num("u_zone", air.zone)
                .vec3("u_paper", air.paper)
                .int("u_boards", 0);
            self.stage.draw(gl);
        }
        gl.bind_texture(Gl::TEXTURE_2D, Some(&self.sign));
        self.floor
            .bind(gl)
            .mat4("u_vp", vp)
            .vec3("u_eye", camera.eye)
            .vec3s("u_half", &golden)
            .num("u_ink", air.ink)
            .num("u_zone", air.zone)
            .num("u_flip", flip)
            .num("u_bonus", air.bonus_line)
            .num("u_lobby", f32::from(u8::from(air.lobby_open)))
            .num("u_time", air.time)
            .vec3("u_paper", air.paper)
            .int("u_sign", 0);
        self.quad.draw(gl);
    }

    fn draw_shadows(
        &self,
        gl: &Gl,
        camera: &Camera,
        vp: Mat4,
        figures: &[Figure],
        air: &Atmosphere,
    ) {
        gl.enable(Gl::BLEND);
        gl.enable(Gl::STENCIL_TEST);
        gl.stencil_func(Gl::EQUAL, 0, 0xff);
        gl.stencil_op(Gl::KEEP, Gl::KEEP, Gl::INCR);
        gl.depth_mask(false);
        let light = key_light(camera);
        for figure in figures {
            let look = look_of(figure.side, figure.player);
            self.athlete
                .bind(gl)
                .int("u_pass", 2)
                .mat4("u_vp", vp)
                .vec3("u_light", light)
                .num("u_ink", air.ink)
                .vec4s("u_bones", &figure.rig.palette());
            self.models[look.build as usize].coarse.draw(gl);
        }
        gl.depth_mask(true);
        gl.disable(Gl::STENCIL_TEST);
        gl.disable(Gl::BLEND);
    }

    fn dress<'a>(&'a self, gl: &'a Gl, figure: &Figure) -> Bound<'a> {
        let look = look_of(figure.side, figure.player);
        let kit = KITS[figure.side.index()];
        gl.active_texture(Gl::TEXTURE0);
        gl.bind_texture(
            Gl::TEXTURE_2D,
            Some(&self.atlases[squad_index(figure.side, figure.player)]),
        );
        self.athlete
            .bind(gl)
            .vec4s("u_bones", &figure.rig.palette())
            .vec3("u_skin", rgb(look.skin))
            .vec3("u_hair", rgb(look.hair))
            .vec3("u_kit", rgb(kit.main))
            .vec3("u_trim", rgb(kit.trim))
            .vec3("u_shorts", rgb(kit.shorts))
            .vec3("u_shoe", rgb(kit.shoe))
            .vec4("u_aura", rgb(kit.glow).extend(figure.aura))
            .int("u_face", figure.mood as i32)
            .int("u_atlas", 0)
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_figure(
        &self,
        gl: &Gl,
        camera: &Camera,
        vp: Mat4,
        figure: &Figure,
        ink: f32,
        zone: f32,
        size: Vec2,
    ) {
        let look = look_of(figure.side, figure.player);
        let model = &self.models[look.build as usize];
        let body = if figure.near {
            &model.fine
        } else {
            &model.coarse
        };
        let hair = &self.hair[squad_index(figure.side, figure.player)];
        let bound = self
            .dress(gl, figure)
            .mat4("u_vp", vp)
            .vec3("u_eye", camera.eye)
            .vec3("u_light", key_light(camera))
            .vec2("u_resolution", size)
            .num("u_line", size.y / 720.0 * (1.35 + 1.5 * ink))
            .num("u_ink", ink)
            .num("u_zone", zone);
        bound.int("u_pass", 0);
        body.draw(gl);
        hair.draw(gl);
        gl.enable(Gl::CULL_FACE);
        gl.cull_face(Gl::FRONT);
        bound.int("u_pass", 1);
        body.draw(gl);
        hair.draw(gl);
        gl.disable(Gl::CULL_FACE);
    }

    fn draw_sprites(
        &mut self,
        gl: &Gl,
        camera: &Camera,
        vp: Mat4,
        sprites: &[f32],
        air: &Atmosphere,
    ) {
        gl.enable(Gl::BLEND);
        gl.depth_mask(false);
        self.fx.bind(gl).mat4("u_vp", vp);
        let glow = 1.0 - air.ink;
        if glow > 0.02 {
            let (right, up) = camera.axes();
            self.light_batch.begin(right, up);
            let tint = vec3(1.0, 0.80, 0.46).lerp(vec3(0.35, 0.55, 1.0), air.zone)
                * (0.85 - 0.45 * air.zone);
            for (i, at) in stage::lamps().enumerate() {
                let far = camera.eye.distance(at);
                let twinkle = 1.0 + 0.06 * (air.time * 3.0 + i as f32).sin();
                self.light_batch.sprite(
                    at,
                    (0.55 + far * 0.028) * twinkle,
                    (tint * glow).extend(1.0),
                    Shape::Glow,
                );
            }
            self.lights.refill(gl, &bytes(&self.light_batch.data));
            self.lights.draw(gl);
        }
        if !sprites.is_empty() {
            self.sprites.refill(gl, &bytes(sprites));
            self.sprites.draw(gl);
        }
        gl.depth_mask(true);
        gl.disable(Gl::BLEND);
    }

    fn overlay(&self, gl: &Gl, mode: i32, color: Vec4, air: &Atmosphere) {
        let size = self.resolution();
        self.screen
            .bind(gl)
            .int("u_mode", mode)
            .vec4("u_rect", vec4(-1.0, -1.0, 1.0, 1.0))
            .num("u_slant", 0.0)
            .vec4("u_color", color)
            .vec2("u_centre", air.speed_centre)
            .num("u_amount", air.speed)
            .num("u_time", air.time)
            .num("u_aspect", size.x / size.y);
        self.quad.draw(gl);
    }

    fn draw_overlays(&self, gl: &Gl, air: &Atmosphere) {
        gl.enable(Gl::BLEND);
        gl.disable(Gl::DEPTH_TEST);
        if air.vignette > 0.01 && air.ink < 0.98 {
            self.overlay(
                gl,
                2,
                vec4(0.03, 0.01, 0.05, air.vignette * (1.0 - air.ink)),
                air,
            );
        }
        if air.speed > 0.01 {
            let line = if air.ink > 0.5 && air.paper.x > 0.5 {
                vec4(0.05, 0.04, 0.06, 0.9)
            } else {
                vec4(1.0, 0.98, 0.92, 0.75)
            };
            self.overlay(gl, 0, line, air);
        }
        if air.flash.w > 0.01 {
            self.overlay(gl, 1, air.flash, air);
        }
        gl.enable(Gl::DEPTH_TEST);
        gl.disable(Gl::BLEND);
    }

    /// A slanted manga panel with a live close-up of one athlete's eyes.
    fn draw_cut_in(&self, gl: &Gl, figure: &Figure, cut: CutIn, time: f32) {
        use crate::athlete::skeleton::Bone;
        let size = self.resolution();
        let aspect = size.x / size.y;
        let half = if aspect > 1.0 { 0.24 } else { 0.115 } * cut.open;
        let middle = if cut.low { -0.42 } else { 0.40 };
        let slant = 0.05 * aspect.min(1.6);
        let kit = KITS[figure.side.index()];
        gl.disable(Gl::DEPTH_TEST);
        gl.enable(Gl::STENCIL_TEST);
        gl.clear(Gl::STENCIL_BUFFER_BIT);
        gl.stencil_op(Gl::KEEP, Gl::KEEP, Gl::REPLACE);
        let panel = |grow: f32, mode: i32, color: Vec3, streak: Vec3| {
            self.screen
                .bind(gl)
                .int("u_mode", mode)
                .vec4(
                    "u_rect",
                    vec4(-1.0, middle - half - grow, 1.0, middle + half + grow),
                )
                .num("u_slant", slant)
                .vec4("u_color", color.extend(1.0))
                .vec4("u_color2", streak.extend(1.0))
                .num("u_time", time);
            self.quad.draw(gl);
        };
        gl.stencil_func(Gl::ALWAYS, 1, 0xff);
        panel(0.018, 1, Vec3::splat(0.04), Vec3::ZERO);
        gl.stencil_func(Gl::ALWAYS, 2, 0xff);
        panel(0.0, 3, rgb(kit.main) * 0.75, rgb(kit.glow));
        gl.stencil_func(Gl::EQUAL, 2, 0xff);
        gl.stencil_op(Gl::KEEP, Gl::KEEP, Gl::KEEP);
        gl.enable(Gl::DEPTH_TEST);
        gl.clear(Gl::DEPTH_BUFFER_BIT);

        let head = figure.rig.turn(Bone::Head);
        let face = figure.rig.point(Bone::Head, vec3(0.0, 1.722, 0.06));
        let fov = 0.42_f32;
        let shown = if aspect > 1.0 { 0.175 } else { 0.12 } / aspect;
        let distance = shown / (fov * 0.5).tan();
        let eye = face + head * vec3(0.30 - 0.12 * cut.drift, -0.02, 1.0).normalize() * distance;
        let camera = Camera {
            eye,
            target: face,
            fov,
            roll: 0.0,
            shift: 0.0,
        };
        let up = head * Vec3::Y;
        let sideways = head * Vec3::X * (0.02 - 0.04 * cut.drift);
        let view = Mat4::from_translation(vec3(0.0, middle, 0.0))
            * perspective(fov, aspect, 0.05, 10.0)
            * look_at_mat4(eye + sideways, face + sideways, up);
        self.draw_figure(gl, &camera, view, figure, 0.0, 0.0, size);
        gl.disable(Gl::STENCIL_TEST);
    }
}
