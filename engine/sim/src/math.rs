//! libm everywhere, so a match plays out bit for bit the same in WebAssembly and on the server.
pub use core::f32::consts::PI;
pub fn hyp(x: f32, y: f32) -> f32 {
    libm::sqrtf(x * x + y * y)
}
pub fn atan2(y: f32, x: f32) -> f32 {
    libm::atan2f(y, x)
}
pub fn sin(a: f32) -> f32 {
    libm::sinf(a)
}
pub fn cos(a: f32) -> f32 {
    libm::cosf(a)
}
pub fn wrap(a: f32) -> f32 {
    a - 2.0 * PI * libm::roundf(a / (2.0 * PI))
}
pub fn sign(v: f32) -> f32 {
    if v < 0.0 { -1.0 } else { 1.0 }
}
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V {
    pub x: f32,
    pub z: f32,
}
impl V {
    pub const fn new(x: f32, z: f32) -> V {
        V { x, z }
    }
    pub fn from_angle(a: f32) -> V {
        V::new(cos(a), sin(a))
    }
    pub fn len(self) -> f32 {
        hyp(self.x, self.z)
    }
    pub fn angle(self) -> f32 {
        atan2(self.z, self.x)
    }
    pub fn dot(self, o: V) -> f32 {
        self.x * o.x + self.z * o.z
    }
    pub fn dist(self, o: V) -> f32 {
        (self - o).len()
    }
    pub fn capped(self, max: f32) -> V {
        let l = self.len();
        if l > max { self * (max / l) } else { self }
    }
    /// Unit vector, or `or` when there is no direction to speak of.
    pub fn unit_or(self, or: V) -> V {
        let l = self.len();
        if l > 1e-4 { self * (1.0 / l) } else { or }
    }
}
impl core::ops::Add for V {
    type Output = V;
    fn add(self, o: V) -> V {
        V::new(self.x + o.x, self.z + o.z)
    }
}
impl core::ops::Sub for V {
    type Output = V;
    fn sub(self, o: V) -> V {
        V::new(self.x - o.x, self.z - o.z)
    }
}
impl core::ops::Mul<f32> for V {
    type Output = V;
    fn mul(self, k: f32) -> V {
        V::new(self.x * k, self.z * k)
    }
}
