use core::ops::{Add, AddAssign, Mul, Neg, Sub};

pub const PI: f32 = core::f32::consts::PI;
pub const TAU: f32 = core::f32::consts::TAU;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V2 {
    pub x: f32,
    pub z: f32,
}

pub const fn v2(x: f32, z: f32) -> V2 {
    V2 { x, z }
}

impl V2 {
    pub const ZERO: V2 = v2(0.0, 0.0);

    pub fn from_yaw(yaw: f32) -> V2 {
        v2(libm::cosf(yaw), libm::sinf(yaw))
    }
    pub fn dot(self, o: V2) -> f32 {
        self.x * o.x + self.z * o.z
    }
    pub fn len(self) -> f32 {
        libm::sqrtf(self.dot(self))
    }
    pub fn yaw(self) -> f32 {
        libm::atan2f(self.z, self.x)
    }
    pub fn norm_or(self, other: V2) -> V2 {
        let l = self.len();
        if l > 1e-4 { self * (1.0 / l) } else { other }
    }
    pub fn clamp_len(self, max: f32) -> V2 {
        let l = self.len();
        if l > max { self * (max / l) } else { self }
    }
    /// The right-hand side of an athlete facing this way.
    pub fn right(self) -> V2 {
        v2(-self.z, self.x)
    }
    pub fn lerp(self, o: V2, t: f32) -> V2 {
        self + (o - self) * t
    }
}

impl Add for V2 {
    type Output = V2;
    fn add(self, o: V2) -> V2 {
        v2(self.x + o.x, self.z + o.z)
    }
}
impl AddAssign for V2 {
    fn add_assign(&mut self, o: V2) {
        *self = *self + o;
    }
}
impl Sub for V2 {
    type Output = V2;
    fn sub(self, o: V2) -> V2 {
        v2(self.x - o.x, self.z - o.z)
    }
}
impl Mul<f32> for V2 {
    type Output = V2;
    fn mul(self, k: f32) -> V2 {
        v2(self.x * k, self.z * k)
    }
}
impl Neg for V2 {
    type Output = V2;
    fn neg(self) -> V2 {
        v2(-self.x, -self.z)
    }
}

pub fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
pub fn sat(x: f32) -> f32 {
    x.clamp(0.0, 1.0)
}
/// 0 at `a`, 1 at `b`, either way round.
pub fn ramp(x: f32, a: f32, b: f32) -> f32 {
    sat((x - a) / (b - a))
}
pub fn wrap(a: f32) -> f32 {
    let mut a = a;
    while a > PI {
        a -= TAU;
    }
    while a < -PI {
        a += TAU;
    }
    a
}
pub fn toward(x: f32, to: f32, by: f32) -> f32 {
    if x < to { (x + by).min(to) } else { (x - by).max(to) }
}
pub fn turn(yaw: f32, to: f32, by: f32) -> f32 {
    wrap(yaw + wrap(to - yaw).clamp(-by, by))
}
pub fn sin(x: f32) -> f32 {
    libm::sinf(x)
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Rng {
    pub state: u32,
}

impl Rng {
    pub fn new(seed: u32) -> Rng {
        let mut r = Rng { state: seed ^ 0x9e37_79b9 };
        r.bits();
        r
    }
    pub fn bits(&mut self) -> u32 {
        self.state = self.state.wrapping_add(0x9e37_79b9);
        let mut z = self.state;
        z = (z ^ (z >> 16)).wrapping_mul(0x85eb_ca6b);
        z = (z ^ (z >> 13)).wrapping_mul(0xc2b2_ae35);
        z ^ (z >> 16)
    }
    pub fn unit(&mut self) -> f32 {
        (self.bits() >> 8) as f32 * (1.0 / 16_777_216.0)
    }
    pub fn range(&mut self, a: f32, b: f32) -> f32 {
        lerp(a, b, self.unit())
    }
    pub fn signed(&mut self) -> f32 {
        self.unit() * 2.0 - 1.0
    }
    pub fn chance(&mut self, p: f32) -> bool {
        self.unit() < p
    }
}
