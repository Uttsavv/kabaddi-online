use super::skeleton::{
    ALL_BONES, ANKLE_HEIGHT, BONES, Bone, FOREARM, HIPS, Hand, Rig, SHIN, THIGH, UPPER_ARM,
    arm_dir, leg_dir, rest,
};
use glam::{EulerRot, Mat3, Quat, Vec2, Vec3, vec2, vec3};

/// Targets in the athlete's own frame: +z is where they face, +x is their left.
/// Leaning happens at the hips; `bow` is the only curve the back is allowed.
#[derive(Clone, Copy, Debug)]
pub struct Pose {
    pub hips: Vec3,
    pub lean: Vec3,
    pub bow: Vec3,
    pub gaze: Vec3,
    pub hands: [Vec3; 2],
    pub elbows: [Vec3; 2],
    pub wrists: [Vec2; 2],
    pub feet: [Vec3; 2],
    pub toes: [Vec2; 2],
}

pub const MAX_BOW: f32 = 0.28;

impl Pose {
    pub fn standing() -> Self {
        Pose {
            hips: vec3(0.0, 0.965, 0.0),
            lean: Vec3::ZERO,
            bow: Vec3::ZERO,
            gaze: Vec3::ZERO,
            hands: [vec3(0.10, -0.50, 0.06), vec3(-0.10, -0.50, 0.06)],
            elbows: [vec3(0.6, -0.4, -1.0), vec3(-0.6, -0.4, -1.0)],
            wrists: [Vec2::ZERO; 2],
            feet: [vec3(0.12, 0.0, 0.0), vec3(-0.12, 0.0, 0.0)],
            toes: [vec2(0.18, 0.0), vec2(-0.18, 0.0)],
        }
    }

    pub fn mirrored(self) -> Self {
        let flip = |v: Vec3| vec3(-v.x, v.y, v.z);
        let turn = |v: Vec3| vec3(v.x, -v.y, -v.z);
        Pose {
            hips: flip(self.hips),
            lean: turn(self.lean),
            bow: turn(self.bow),
            gaze: turn(self.gaze),
            hands: [flip(self.hands[1]), flip(self.hands[0])],
            elbows: [flip(self.elbows[1]), flip(self.elbows[0])],
            wrists: [self.wrists[1], self.wrists[0]],
            feet: [flip(self.feet[1]), flip(self.feet[0])],
            toes: [
                vec2(-self.toes[1].x, self.toes[1].y),
                vec2(-self.toes[0].x, self.toes[0].y),
            ],
        }
    }

    pub fn mix(self, to: Pose, t: f32) -> Pose {
        let pair = |a: [Vec3; 2], b: [Vec3; 2]| [a[0].lerp(b[0], t), a[1].lerp(b[1], t)];
        let pair2 = |a: [Vec2; 2], b: [Vec2; 2]| [a[0].lerp(b[0], t), a[1].lerp(b[1], t)];
        Pose {
            hips: self.hips.lerp(to.hips, t),
            lean: self.lean.lerp(to.lean, t),
            bow: self.bow.lerp(to.bow, t),
            gaze: self.gaze.lerp(to.gaze, t),
            hands: pair(self.hands, to.hands),
            elbows: pair(self.elbows, to.elbows),
            wrists: pair2(self.wrists, to.wrists),
            feet: pair(self.feet, to.feet),
            toes: pair2(self.toes, to.toes),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Root {
    pub pos: Vec3,
    pub yaw: f32,
}

/// World-space hand goals with a 0..1 weight, for touching and gripping other athletes.
pub type HandGoals = [Option<(Vec3, f32)>; 2];

fn euler(v: Vec3) -> Quat {
    Quat::from_euler(EulerRot::YXZ, v.y, v.x, v.z)
}

fn basis(dir: Vec3, normal: Vec3) -> Mat3 {
    let x = dir.normalize_or(Vec3::X);
    let z = (normal - x * normal.dot(x)).normalize_or(x.any_orthonormal_vector());
    Mat3::from_cols(x, z.cross(x), z)
}

struct Limb {
    mid: Vec3,
    end: Vec3,
    upper: Quat,
    lower: Quat,
}

fn two_bone(
    root: Vec3,
    target: Vec3,
    pole: Vec3,
    lengths: (f32, f32),
    rest_dir: Vec3,
    rest_pole: Vec3,
) -> Limb {
    let (a, b) = lengths;
    let gap = target - root;
    let reach = gap.length().clamp((a - b).abs() + 0.12, (a + b) * 0.998);
    let axis = gap.normalize_or(rest_dir);
    let out = (pole - axis * pole.dot(axis)).normalize_or(axis.any_orthonormal_vector());
    let along = (a * a - b * b + reach * reach) / (2.0 * reach);
    let off = (a * a - along * along).max(0.0).sqrt();
    let mid = root + axis * along + out * off;
    let end = root + axis * reach;
    let normal = axis.cross(out);
    let from = basis(rest_dir, rest_dir.cross(rest_pole)).transpose();
    Limb {
        mid,
        end,
        upper: Quat::from_mat3(&(basis(mid - root, normal) * from)),
        lower: Quat::from_mat3(&(basis(end - mid, normal) * from)),
    }
}

pub fn solve(pose: &Pose, root: Root, goals: &HandGoals) -> Rig {
    let facing = Quat::from_rotation_y(root.yaw);
    let place = |v: Vec3| root.pos + facing * v;
    let mut pos = [Vec3::ZERO; BONES];
    let mut rot = [facing; BONES];
    let bow = pose.bow.clamp(Vec3::splat(-MAX_BOW), Vec3::splat(MAX_BOW));

    let hips_turn = facing * euler(pose.lean);
    let ankles = Hand::BOTH.map(|side| {
        let i = side.index();
        let pitch = pose.toes[i].y;
        let lift = ANKLE_HEIGHT + pitch.max(0.0).sin() * 0.13;
        place(pose.feet[i] + Vec3::Y * lift)
    });
    let mut hips = place(pose.hips);
    for side in Hand::BOTH {
        let [_, thigh, ..] = side.leg();
        let joint = hips + hips_turn * (rest(thigh) - HIPS);
        let ankle = ankles[side.index()];
        if pose.feet[side.index()].y < 0.05 {
            let flat = vec2(joint.x - ankle.x, joint.z - ankle.z).length();
            let leg = (THIGH + SHIN) * 0.992;
            let highest = ankle.y + (leg * leg - flat * flat).max(0.02).sqrt();
            hips.y -= (joint.y - highest).max(0.0);
        }
    }

    let mut set = |bone: Bone, p: Vec3, r: Quat| {
        pos[bone as usize] = p;
        rot[bone as usize] = r;
    };
    let step = |from: Bone, p: Vec3, r: Quat, to: Bone| p + r * (rest(to) - rest(from));

    set(Bone::Hips, hips, hips_turn);
    let spine_at = step(Bone::Hips, hips, hips_turn, Bone::Spine);
    let spine_turn = hips_turn * euler(bow * 0.45);
    set(Bone::Spine, spine_at, spine_turn);
    let chest_at = step(Bone::Spine, spine_at, spine_turn, Bone::Chest);
    let chest_turn = spine_turn * euler(bow * 0.55);
    set(Bone::Chest, chest_at, chest_turn);
    let head_turn = facing * euler(pose.gaze);
    let neck_at = step(Bone::Chest, chest_at, chest_turn, Bone::Neck);
    let neck_turn = chest_turn.slerp(head_turn, 0.5);
    set(Bone::Neck, neck_at, neck_turn);
    let head_at = step(Bone::Neck, neck_at, neck_turn, Bone::Head);
    set(Bone::Head, head_at, chest_turn.slerp(head_turn, 0.92));

    for side in Hand::BOTH {
        let i = side.index();
        let s = side.sign();
        let [clav, upper, elbow_half, fore, palm] = side.arm();
        let raise = ((pose.hands[i].y + 0.05) / 0.5).clamp(0.0, 1.0) * 0.38;
        let forward = (pose.hands[i].z / 0.55).clamp(-0.6, 1.0) * 0.26;
        let clav_at = step(Bone::Chest, chest_at, chest_turn, clav);
        let clav_turn = chest_turn * euler(vec3(0.0, -forward * s, raise * s));
        set(clav, clav_at, clav_turn);
        let shoulder = step(clav, clav_at, clav_turn, upper);
        let own = shoulder + facing * pose.hands[i];
        let target = goals[i].map_or(own, |(goal, w)| own.lerp(goal, w));
        let arm = two_bone(
            shoulder,
            target,
            facing * pose.elbows[i],
            (UPPER_ARM, FOREARM),
            arm_dir(side),
            Vec3::NEG_Z,
        );
        set(upper, shoulder, arm.upper);
        set(fore, arm.mid, arm.lower);
        set(elbow_half, arm.mid, arm.upper.slerp(arm.lower, 0.5));
        let wrist = Quat::from_axis_angle(arm_dir(side), pose.wrists[i].y * s)
            * Quat::from_rotation_z(pose.wrists[i].x * s);
        set(palm, arm.end, arm.lower * wrist);

        let [groin, thigh, knee_half, shin, foot] = side.leg();
        let hip = step(Bone::Hips, hips, hips_turn, thigh);
        let toe_yaw = pose.toes[i].x;
        let pole = facing * vec3(toe_yaw.sin() + 0.10 * s, 0.12, toe_yaw.cos());
        let leg = two_bone(hip, ankles[i], pole, (THIGH, SHIN), leg_dir(side), Vec3::Z);
        set(thigh, hip, leg.upper);
        set(groin, hip, hips_turn.slerp(leg.upper, 0.5));
        set(shin, leg.mid, leg.lower);
        set(knee_half, leg.mid, leg.upper.slerp(leg.lower, 0.5));
        set(
            foot,
            leg.end,
            facing * Quat::from_rotation_y(toe_yaw) * Quat::from_rotation_x(pose.toes[i].y),
        );
    }
    debug_assert_eq!(ALL_BONES.len(), BONES);
    Rig { pos, rot }
}

/// Smooths between poses and layers a planted-foot gait on top, so feet never skate.
#[derive(Clone, Debug)]
pub struct Animator {
    pub pose: Pose,
    pub yaw: f32,
    phase: f32,
    stride: Vec2,
}

fn angle_gap(from: f32, to: f32) -> f32 {
    let tau = std::f32::consts::TAU;
    (to - from + std::f32::consts::PI).rem_euclid(tau) - std::f32::consts::PI
}

impl Animator {
    pub fn new(yaw: f32, phase: f32) -> Self {
        Animator {
            pose: Pose::standing(),
            yaw,
            phase,
            stride: Vec2::ZERO,
        }
    }

    pub fn snap(&mut self, goal: Pose, yaw: f32) {
        self.pose = goal;
        self.yaw = yaw;
        self.stride = Vec2::ZERO;
    }

    pub fn advance(
        &mut self,
        goal: Pose,
        yaw: f32,
        velocity: Vec2,
        rate: f32,
        walk: bool,
        dt: f32,
    ) {
        self.pose = self.pose.mix(goal, 1.0 - (-rate * dt).exp());
        self.yaw += angle_gap(self.yaw, yaw) * (1.0 - (-14.0 * dt).exp());
        let (sin, cos) = self.yaw.sin_cos();
        let local = vec2(
            velocity.x * cos - velocity.y * sin,
            velocity.x * sin + velocity.y * cos,
        );
        let want = if walk { local } else { Vec2::ZERO };
        self.stride = self.stride.lerp(want, 1.0 - (-16.0 * dt).exp());
        self.phase = (self.phase + cadence(self.stride.length()) * dt).fract();
    }

    pub fn rig(&self, pos: Vec2, goals: &HandGoals) -> Rig {
        let mut pose = self.pose;
        let speed = self.stride.length();
        let blend = ((speed - 0.12) / 0.5).clamp(0.0, 1.0);
        if blend > 0.0 {
            let stance = 0.56 - 0.022 * speed;
            let travel = self.stride * stance / cadence(speed);
            for side in Hand::BOTH {
                let i = side.index();
                let p = (self.phase + 0.5 * i as f32).fract();
                let (swing, lift) = if p < stance {
                    (0.5 - p / stance, 0.0)
                } else {
                    let t = (p - stance) / (1.0 - stance);
                    let ease = t * t * (3.0 - 2.0 * t);
                    (ease - 0.5, (t * std::f32::consts::PI).sin())
                };
                let foot = &mut pose.feet[i];
                let run = (self.stride.y.abs() / 3.2).min(1.0);
                foot.x *= 1.0 - 0.35 * run * blend;
                foot.z *= 1.0 - blend * (0.35 + 0.6 * run);
                foot.x += travel.x * swing * blend;
                foot.z += travel.y * swing * blend;
                foot.y += lift * (0.055 + 0.055 * speed) * blend;
                let push = if p < stance {
                    (p / stance - 0.6).max(0.0) * 1.3
                } else {
                    lift * 0.7
                };
                pose.toes[i].y += push * run * blend * self.stride.y.signum().max(0.0);
                pose.hands[1 - i].z += swing * 0.42 * run * blend;
                pose.hands[1 - i].y += swing.abs() * 0.18 * run * blend;
            }
            let bob = (self.phase * std::f32::consts::TAU * 2.0).cos();
            pose.hips.y -= (0.010 + 0.010 * speed) * (1.0 - bob) * 0.5 * blend;
            let twist = (self.phase * std::f32::consts::TAU).sin() * 0.05 * speed * blend;
            pose.lean.y += twist.clamp(-0.16, 0.16);
            pose.bow.y -= twist.clamp(-0.16, 0.16) * 1.4;
        }
        solve(
            &pose,
            Root {
                pos: vec3(pos.x, 0.0, pos.y),
                yaw: self.yaw,
            },
            goals,
        )
    }
}

fn cadence(speed: f32) -> f32 {
    1.25 + speed * 0.33
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn planted_feet_stay_put_while_the_body_travels() {
        for velocity in [vec2(0.0, 3.6), vec2(2.4, 0.0), vec2(-1.2, -2.0)] {
            let mut a = Animator::new(0.0, 0.0);
            let mut pos = Vec2::ZERO;
            let dt = 1.0 / 60.0;
            let mut last: [Option<Vec3>; 2] = [None; 2];
            let mut worst = 0.0_f32;
            for frame in 0..240 {
                a.advance(Pose::standing(), 0.0, velocity, 12.0, true, dt);
                pos += velocity * dt;
                let rig = a.rig(pos, &[None; 2]);
                for side in Hand::BOTH {
                    let [.., foot] = side.leg();
                    let p = rig.at(foot);
                    let planted = p.y < ANKLE_HEIGHT + 0.002;
                    if let (Some(old), true, true) = (last[side.index()], planted, frame > 90) {
                        worst = worst.max((p - old).length());
                    }
                    last[side.index()] = planted.then_some(p);
                }
            }
            assert!(worst < 0.012, "foot slid {worst} per frame at {velocity}");
        }
    }

    #[test]
    fn knees_bend_forward_and_elbows_bend_back() {
        let mut pose = Pose::standing();
        pose.hips.y = 0.6;
        pose.hands = [vec3(0.05, -0.1, 0.35); 2];
        let rig = solve(
            &pose,
            Root {
                pos: Vec3::ZERO,
                yaw: 0.0,
            },
            &[None; 2],
        );
        for side in Hand::BOTH {
            let [_, thigh, _, shin, foot] = side.leg();
            assert!(rig.at(shin).z > rig.at(thigh).z + 0.1);
            assert!(rig.at(shin).z > rig.at(foot).z + 0.1);
            let [_, arm, _, fore, palm] = side.arm();
            assert!(rig.at(fore).y < rig.at(arm).y);
            assert!(rig.at(fore).z < rig.at(palm).z);
        }
    }
}
