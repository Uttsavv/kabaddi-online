use glam::{Vec3, Vec4};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Solid = 0,
    Glow = 1,
    Ribbon = 2,
    Puff = 3,
    Drop = 4,
    Ring = 5,
}

/// Camera-facing sprites and ribbons, rebuilt every frame.
#[derive(Default)]
pub struct Batch {
    pub data: Vec<f32>,
    right: Vec3,
    up: Vec3,
}

impl Batch {
    pub fn begin(&mut self, right: Vec3, up: Vec3) {
        self.data.clear();
        self.right = right;
        self.up = up;
    }

    fn vertex(&mut self, p: Vec3, color: Vec4, u: f32, v: f32, shape: Shape) {
        self.data.extend(p.to_array());
        self.data.extend(color.to_array());
        self.data.extend([u, v, shape as u8 as f32]);
    }

    fn quad(&mut self, corners: [Vec3; 4], color: Vec4, shape: Shape) {
        const UV: [(f32, f32); 4] = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)];
        for i in [0, 1, 2, 0, 2, 3] {
            self.vertex(corners[i], color, UV[i].0, UV[i].1, shape);
        }
    }

    pub fn sprite(&mut self, at: Vec3, size: f32, color: Vec4, shape: Shape) {
        let (r, u) = (self.right * size, self.up * size);
        self.quad(
            [at - r - u, at + r - u, at + r + u, at - r + u],
            color,
            shape,
        );
    }

    pub fn flat(&mut self, at: Vec3, size: f32, color: Vec4, shape: Shape) {
        let (x, z) = (Vec3::X * size, Vec3::Z * size);
        self.quad(
            [at - x - z, at + x - z, at + x + z, at - x + z],
            color,
            shape,
        );
    }

    pub fn shard(&mut self, at: Vec3, a: Vec3, b: Vec3, color: Vec4) {
        for p in [at + a, at + b, at - a * 0.6 - b * 0.8] {
            self.vertex(p, color, 0.5, 0.5, Shape::Solid);
        }
    }

    pub fn ribbon(&mut self, points: &[Vec3], width: f32, eye: Vec3, color: Vec4) {
        let last = points.len().saturating_sub(1).max(1) as f32;
        let edge = |i: usize| {
            let ahead = points[(i + 1).min(points.len() - 1)] - points[i.saturating_sub(1)];
            ahead.cross(eye - points[i]).normalize_or_zero() * width
        };
        for i in 0..points.len().saturating_sub(1) {
            let (ua, ub) = (i as f32 / last, (i + 1) as f32 / last);
            let (a, b) = (points[i], points[i + 1]);
            let (na, nb) = (edge(i), edge(i + 1));
            let shape = Shape::Ribbon;
            self.vertex(a - na, color, ua, 0.0, shape);
            self.vertex(b - nb, color, ub, 0.0, shape);
            self.vertex(b + nb, color, ub, 1.0, shape);
            self.vertex(a - na, color, ua, 0.0, shape);
            self.vertex(b + nb, color, ub, 1.0, shape);
            self.vertex(a + na, color, ua, 1.0, shape);
        }
    }
}
