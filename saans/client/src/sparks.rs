//! Sweat, dust, ink shards and wind: everything that flies for a moment and is gone.

use crate::gfx::fx::{Batch, Shape};
use glam::{Vec3, Vec4, vec3};
use saans_play::Rng;
use std::collections::VecDeque;

struct Spark {
    pos: Vec3,
    vel: Vec3,
    age: f32,
    life: f32,
    size: f32,
    grow: f32,
    pull: f32,
    color: Vec4,
    shape: Shape,
}

struct Swirl {
    centre: Vec3,
    axis: Vec3,
    radius: f32,
    start: f32,
    age: f32,
    life: f32,
    color: Vec4,
}

struct Shard {
    pos: Vec3,
    vel: Vec3,
    a: Vec3,
    b: Vec3,
    age: f32,
    life: f32,
    color: Vec4,
}

pub struct Sparks {
    rng: Rng,
    sparks: Vec<Spark>,
    swirls: Vec<Swirl>,
    shards: Vec<Shard>,
    trails: [VecDeque<Vec3>; 3],
}

const TRAIL: usize = 16;

impl Sparks {
    pub fn new() -> Self {
        Sparks {
            rng: Rng::new(4),
            sparks: vec![],
            swirls: vec![],
            shards: vec![],
            trails: [const { VecDeque::new() }; 3],
        }
    }

    fn scatter(&mut self) -> Vec3 {
        vec3(
            self.rng.range(-1.0, 1.0),
            self.rng.range(-1.0, 1.0),
            self.rng.range(-1.0, 1.0),
        )
    }

    pub fn sweat(&mut self, at: Vec3, push: Vec3, count: usize) {
        for _ in 0..count {
            let spread = self.scatter();
            self.sparks.push(Spark {
                pos: at + spread * 0.12,
                vel: push * self.rng.range(0.3, 1.0) + spread * 1.3 + Vec3::Y * 1.2,
                age: 0.0,
                life: self.rng.range(0.5, 1.0),
                size: self.rng.range(0.008, 0.026),
                grow: 0.0,
                pull: 5.0,
                color: Vec4::new(0.93, 0.97, 1.0, 0.95),
                shape: Shape::Drop,
            });
        }
    }

    pub fn dust(&mut self, at: Vec3, push: Vec3, count: usize) {
        for _ in 0..count {
            let spread = self.scatter();
            self.sparks.push(Spark {
                pos: at + spread * vec3(0.14, 0.02, 0.14),
                vel: push * 0.35 + spread * vec3(0.8, 0.25, 0.8) + Vec3::Y * 0.35,
                age: 0.0,
                life: self.rng.range(0.25, 0.55),
                size: self.rng.range(0.05, 0.11),
                grow: 0.34,
                pull: 0.0,
                color: Vec4::new(1.0, 0.95, 0.84, 0.55),
                shape: Shape::Puff,
            });
        }
    }

    pub fn shatter(&mut self, at: Vec3, color: Vec3, count: usize) {
        for _ in 0..count {
            let dir = self.scatter();
            let size = self.rng.range(0.02, 0.10);
            let (a, b) = (self.scatter() * size, self.scatter() * size);
            self.shards.push(Shard {
                pos: at + dir * 0.15,
                vel: dir * self.rng.range(1.5, 6.0),
                a,
                b,
                age: 0.0,
                life: self.rng.range(0.35, 0.8),
                color: color.extend(1.0),
            });
        }
    }

    pub fn swirl(&mut self, centre: Vec3, color: Vec4, count: usize) {
        for i in 0..count {
            let tilt = self.scatter() * 0.45;
            self.swirls.push(Swirl {
                centre: centre + Vec3::Y * (self.rng.range(-0.5, 0.5)),
                axis: (Vec3::Y + tilt).normalize(),
                radius: self.rng.range(0.55, 1.35),
                start: self.rng.range(0.0, std::f32::consts::TAU),
                age: -0.03 * i as f32,
                life: self.rng.range(0.40, 0.7),
                color,
            });
        }
    }

    pub fn trail(&mut self, points: [Vec3; 3]) {
        for (trail, p) in self.trails.iter_mut().zip(points) {
            trail.push_front(p);
            trail.truncate(TRAIL);
        }
    }

    pub fn cut_trails(&mut self) {
        self.trails.iter_mut().for_each(VecDeque::clear);
    }

    pub fn advance(&mut self, dt: f32) {
        for s in &mut self.sparks {
            s.age += dt;
            s.vel.y -= s.pull * dt;
            s.vel *= 1.0 - (1.2 * dt).min(0.5);
            s.pos += s.vel * dt;
            s.size += s.grow * dt;
        }
        for s in &mut self.shards {
            s.age += dt;
            s.pos += s.vel * dt;
            s.vel *= 1.0 - (3.0 * dt).min(0.5);
        }
        for s in &mut self.swirls {
            s.age += dt;
        }
        self.sparks.retain(|s| s.age < s.life && s.pos.y > 0.0);
        self.shards.retain(|s| s.age < s.life);
        self.swirls.retain(|s| s.age < s.life);
    }

    pub fn paint(&self, batch: &mut Batch, eye: Vec3, trail_color: Vec4) {
        for s in &self.sparks {
            let fade = 1.0 - (s.age / s.life).powi(2);
            let color = s.color.truncate().extend(s.color.w * fade);
            batch.sprite(s.pos, s.size, color, s.shape);
        }
        for s in &self.shards {
            let keep = 1.0 - s.age / s.life;
            batch.shard(s.pos, s.a * keep, s.b * keep, s.color);
        }
        for s in &self.swirls {
            if s.age < 0.0 {
                continue;
            }
            let t = s.age / s.life;
            let x = s.axis.any_orthonormal_vector();
            let y = s.axis.cross(x);
            let sweep = 3.6 * (1.0 - t * 0.4);
            let head = s.start + t * 5.2;
            let points: Vec<Vec3> = (0..18_u8)
                .map(|i| {
                    let a = head - sweep * f32::from(i) / 17.0;
                    s.centre + (x * a.cos() + y * a.sin()) * s.radius * (0.75 + 0.45 * t)
                })
                .collect();
            let color = s.color.truncate().extend(s.color.w * (1.0 - t * t));
            batch.ribbon(&points, 0.028 * (1.0 - t * 0.5), eye, color);
        }
        if trail_color.w > 0.01 {
            for (trail, width) in self.trails.iter().zip([0.045, 0.030, 0.030]) {
                let points: Vec<Vec3> = trail.iter().copied().collect();
                if points.len() > 3 {
                    batch.ribbon(&points, width, eye, trail_color);
                }
            }
        }
    }
}
