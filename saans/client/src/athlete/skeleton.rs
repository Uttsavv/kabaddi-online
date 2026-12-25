use glam::{Quat, Vec3, vec3};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(usize)]
pub enum Bone {
    Hips,
    Spine,
    Chest,
    Neck,
    Head,
    ClavL,
    ArmL,
    ForeL,
    HandL,
    ClavR,
    ArmR,
    ForeR,
    HandR,
    ThighL,
    ShinL,
    FootL,
    ThighR,
    ShinR,
    FootR,
    ElbowL,
    ElbowR,
    KneeL,
    KneeR,
    GroinL,
    GroinR,
}

pub const BONES: usize = 25;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hand {
    Left,
    Right,
}

impl Hand {
    pub const BOTH: [Hand; 2] = [Hand::Left, Hand::Right];

    pub fn sign(self) -> f32 {
        match self {
            Hand::Left => 1.0,
            Hand::Right => -1.0,
        }
    }

    pub fn index(self) -> usize {
        match self {
            Hand::Left => 0,
            Hand::Right => 1,
        }
    }

    pub fn arm(self) -> [Bone; 5] {
        match self {
            Hand::Left => [
                Bone::ClavL,
                Bone::ArmL,
                Bone::ElbowL,
                Bone::ForeL,
                Bone::HandL,
            ],
            Hand::Right => [
                Bone::ClavR,
                Bone::ArmR,
                Bone::ElbowR,
                Bone::ForeR,
                Bone::HandR,
            ],
        }
    }

    pub fn leg(self) -> [Bone; 5] {
        match self {
            Hand::Left => [
                Bone::GroinL,
                Bone::ThighL,
                Bone::KneeL,
                Bone::ShinL,
                Bone::FootL,
            ],
            Hand::Right => [
                Bone::GroinR,
                Bone::ThighR,
                Bone::KneeR,
                Bone::ShinR,
                Bone::FootR,
            ],
        }
    }
}

pub const HIPS: Vec3 = vec3(0.0, 0.98, 0.0);
pub const SPINE: Vec3 = vec3(0.0, 1.10, -0.005);
pub const CHEST: Vec3 = vec3(0.0, 1.26, -0.01);
pub const NECK: Vec3 = vec3(0.0, 1.515, -0.02);
pub const HEAD: Vec3 = vec3(0.0, 1.60, -0.005);
pub const UPPER_ARM: f32 = 0.285;
pub const FOREARM: f32 = 0.26;
pub const THIGH: f32 = 0.45;
pub const SHIN: f32 = 0.42;
pub const ANKLE_HEIGHT: f32 = 0.085;

pub fn arm_dir(side: Hand) -> Vec3 {
    vec3(0.8 * side.sign(), -0.6, 0.0)
}

pub fn shoulder(side: Hand) -> Vec3 {
    vec3(0.186 * side.sign(), 1.452, -0.018)
}

pub fn elbow(side: Hand) -> Vec3 {
    shoulder(side) + arm_dir(side) * UPPER_ARM
}

pub fn wrist(side: Hand) -> Vec3 {
    elbow(side) + arm_dir(side) * FOREARM
}

pub fn hip(side: Hand) -> Vec3 {
    vec3(0.094 * side.sign(), 0.945, 0.0)
}

pub fn knee(side: Hand) -> Vec3 {
    hip(side) + leg_dir(side) * THIGH
}

pub fn ankle(side: Hand) -> Vec3 {
    knee(side) + leg_dir(side) * SHIN
}

pub fn leg_dir(side: Hand) -> Vec3 {
    vec3(0.022 * side.sign(), -0.9997, -0.008).normalize()
}

pub fn rest(bone: Bone) -> Vec3 {
    use Hand::{Left, Right};
    match bone {
        Bone::Hips => HIPS,
        Bone::Spine => SPINE,
        Bone::Chest => CHEST,
        Bone::Neck => NECK,
        Bone::Head => HEAD,
        Bone::ClavL => vec3(0.03, 1.45, -0.015),
        Bone::ClavR => vec3(-0.03, 1.45, -0.015),
        Bone::ArmL => shoulder(Left),
        Bone::ArmR => shoulder(Right),
        Bone::ForeL | Bone::ElbowL => elbow(Left),
        Bone::ForeR | Bone::ElbowR => elbow(Right),
        Bone::HandL => wrist(Left),
        Bone::HandR => wrist(Right),
        Bone::ThighL | Bone::GroinL => hip(Left),
        Bone::ThighR | Bone::GroinR => hip(Right),
        Bone::ShinL | Bone::KneeL => knee(Left),
        Bone::ShinR | Bone::KneeR => knee(Right),
        Bone::FootL => ankle(Left),
        Bone::FootR => ankle(Right),
    }
}

/// World position and rotation-from-rest of every bone.
#[derive(Clone, Copy, Debug)]
pub struct Rig {
    pub pos: [Vec3; BONES],
    pub rot: [Quat; BONES],
}

impl Rig {
    pub fn at(&self, bone: Bone) -> Vec3 {
        self.pos[bone as usize]
    }

    pub fn turn(&self, bone: Bone) -> Quat {
        self.rot[bone as usize]
    }

    pub fn point(&self, bone: Bone, rest_point: Vec3) -> Vec3 {
        self.at(bone) + self.turn(bone) * (rest_point - rest(bone))
    }

    /// Row-major 3x4 matrices, ready for a `vec4[3 * BONES]` uniform.
    pub fn palette(&self) -> Vec<f32> {
        let mut out = Vec::with_capacity(BONES * 12);
        for (i, &bone) in ALL_BONES.iter().enumerate() {
            let r = glam::Mat3::from_quat(self.rot[i]);
            let t = self.pos[i] - r * rest(bone);
            for row in 0..3 {
                out.extend_from_slice(&[r.x_axis[row], r.y_axis[row], r.z_axis[row], t[row]]);
            }
        }
        out
    }
}

pub const ALL_BONES: [Bone; BONES] = [
    Bone::Hips,
    Bone::Spine,
    Bone::Chest,
    Bone::Neck,
    Bone::Head,
    Bone::ClavL,
    Bone::ArmL,
    Bone::ForeL,
    Bone::HandL,
    Bone::ClavR,
    Bone::ArmR,
    Bone::ForeR,
    Bone::HandR,
    Bone::ThighL,
    Bone::ShinL,
    Bone::FootL,
    Bone::ThighR,
    Bone::ShinR,
    Bone::FootR,
    Bone::ElbowL,
    Bone::ElbowR,
    Bone::KneeL,
    Bone::KneeR,
    Bone::GroinL,
    Bone::GroinR,
];
