//! Key poses for every kabaddi action, and which one an athlete plays right now.

use super::pose::Pose;
use glam::{Vec3, vec2, vec3};
use saans_play::{DefenderState, Dodge, Limb, RaiderState, Tackle};
use std::f32::consts::PI;

#[derive(Clone, Copy, Debug)]
pub struct Cue {
    pub pose: Pose,
    pub rate: f32,
    pub walk: bool,
}

fn cue(pose: Pose, rate: f32, walk: bool) -> Cue {
    Cue { pose, rate, walk }
}

fn arc(t: f32) -> f32 {
    (t.clamp(0.0, 1.0) * PI).sin()
}

pub fn guard(breath: f32) -> Pose {
    let sway = (breath * 2.6).sin();
    Pose {
        hips: vec3(0.0, 0.735 + sway * 0.012, -0.10),
        lean: vec3(0.62, 0.0, 0.0),
        bow: vec3(0.05, 0.0, 0.0),
        gaze: vec3(0.04, 0.0, 0.0),
        hands: [
            vec3(0.19, -0.23 + sway * 0.015, 0.31),
            vec3(-0.19, -0.23 - sway * 0.015, 0.31),
        ],
        elbows: [vec3(1.0, -0.9, -0.3), vec3(-1.0, -0.9, -0.3)],
        wrists: [vec2(0.45, 0.8); 2],
        feet: [vec3(0.31, 0.0, 0.05), vec3(-0.31, 0.0, -0.05)],
        toes: [vec2(0.42, 0.0), vec2(-0.42, 0.0)],
    }
}

pub fn prowl(breath: f32, lean: Dodge) -> Pose {
    let sway = (breath * 5.0).sin();
    let (height, pitch) = match lean {
        Dodge::Jump => (0.90, 0.22),
        Dodge::Duck => (0.74, 0.62),
        Dodge::Side => (0.84, 0.36),
    };
    let roll = if lean == Dodge::Side {
        sway * 0.10
    } else {
        0.0
    };
    Pose {
        hips: vec3(roll * 0.6, height + sway * 0.012, -0.05),
        lean: vec3(pitch, -0.30, roll),
        bow: vec3(0.02, -0.12, 0.0),
        gaze: vec3(0.02, 0.0, 0.0),
        hands: [
            vec3(0.10, -0.02 + sway * 0.02, 0.46),
            vec3(-0.24, -0.24, 0.20),
        ],
        elbows: [vec3(0.7, -1.0, 0.0), vec3(-1.0, -0.6, -0.8)],
        wrists: [vec2(0.35, 0.9), vec2(0.2, 0.5)],
        feet: [vec3(0.17, 0.0, 0.25), vec3(-0.19, 0.0, -0.22)],
        toes: [vec2(0.10, 0.0), vec2(-0.45, 0.12)],
    }
}

pub fn sprint() -> Pose {
    Pose {
        hips: vec3(0.0, 0.90, 0.0),
        lean: vec3(0.30, 0.0, 0.0),
        bow: vec3(0.02, 0.0, 0.0),
        gaze: vec3(-0.02, 0.0, 0.0),
        hands: [vec3(0.05, -0.24, 0.17), vec3(-0.05, -0.24, 0.17)],
        elbows: [vec3(0.45, -0.3, -1.0), vec3(-0.45, -0.3, -1.0)],
        wrists: [vec2(0.0, 0.2); 2],
        feet: [vec3(0.11, 0.0, 0.0), vec3(-0.11, 0.0, 0.0)],
        toes: [vec2(0.05, 0.0), vec2(-0.05, 0.0)],
    }
}

fn hand_touch() -> Pose {
    Pose {
        hips: vec3(0.0, 0.68, 0.16),
        lean: vec3(0.72, 0.55, 0.0),
        bow: vec3(0.0, 0.26, 0.0),
        gaze: vec3(-0.05, 0.0, 0.0),
        hands: [vec3(0.30, -0.02, -0.38), vec3(0.06, 0.06, 0.54)],
        elbows: [vec3(0.6, -0.2, -1.0), vec3(-0.8, -1.0, 0.0)],
        wrists: [vec2(0.0, 0.3), vec2(0.15, 1.2)],
        feet: [vec3(0.20, 0.0, -0.52), vec3(-0.10, 0.0, 0.56)],
        toes: [vec2(0.7, 0.35), vec2(0.0, 0.0)],
    }
}

fn toe_touch() -> Pose {
    Pose {
        hips: vec3(0.0, 0.74, 0.02),
        lean: vec3(-0.34, 0.45, 0.0),
        bow: vec3(0.20, 0.0, 0.0),
        gaze: vec3(0.10, 0.0, 0.0),
        hands: [vec3(0.42, 0.02, -0.12), vec3(-0.34, -0.04, 0.24)],
        elbows: [vec3(0.6, -0.8, -0.6), vec3(-0.6, -0.8, -0.6)],
        wrists: [vec2(0.3, 0.6); 2],
        feet: [vec3(0.14, 0.0, -0.12), vec3(-0.10, 0.30, 0.86)],
        toes: [vec2(0.6, 0.0), vec2(0.0, -0.35)],
    }
}

fn leap(t: f32) -> Pose {
    let up = arc(t);
    let tuck = arc((t - 0.08) / 0.84);
    Pose {
        hips: vec3(0.0, 0.86 + 0.72 * up, 0.0),
        lean: vec3(0.42 - 0.25 * t, 0.0, 0.0),
        bow: vec3(0.10 * tuck, 0.0, 0.0),
        gaze: vec3(0.18, 0.0, 0.0),
        hands: [
            vec3(0.34, 0.10 + 0.18 * up, 0.12),
            vec3(-0.34, 0.10 + 0.18 * up, 0.12),
        ],
        elbows: [vec3(1.0, -0.6, -0.5), vec3(-1.0, -0.6, -0.5)],
        wrists: [vec2(0.4, 0.8); 2],
        feet: [
            vec3(0.15, 0.62 * up + 0.24 * tuck, 0.40 * tuck),
            vec3(-0.17, 0.62 * up + 0.12 * tuck, -0.42 * tuck),
        ],
        toes: [vec2(0.1, 0.1), vec2(-0.1, 0.9 * tuck)],
    }
}

fn dubki(t: f32) -> Pose {
    let low = arc(t).powf(0.6);
    Pose {
        hips: vec3(0.0, 0.84 - 0.42 * low, 0.05),
        lean: vec3(0.45 + 0.72 * low, 0.0, 0.0),
        bow: vec3(0.10, 0.0, 0.0),
        gaze: vec3(0.18, 0.0, 0.0),
        hands: [vec3(0.16, -0.34, 0.30), vec3(-0.26, -0.34, 0.16)],
        elbows: [vec3(1.0, 0.2, -0.4), vec3(-1.0, 0.2, -0.4)],
        wrists: [vec2(0.8, 1.2); 2],
        feet: [
            vec3(0.22, 0.0, 0.42 * low + 0.1),
            vec3(-0.24, 0.0, -0.68 * low - 0.1),
        ],
        toes: [vec2(0.25, 0.0), vec2(-0.3, 0.75 * low)],
    }
}

fn sidestep(t: f32, sign: f32) -> Pose {
    let push = arc(t);
    let pose = Pose {
        hips: vec3(0.08 * push, 0.84 - 0.16 * push, 0.0),
        lean: vec3(0.30, 0.35 * push, 0.42 * push),
        bow: vec3(0.0, 0.18 * push, 0.12 * push),
        gaze: vec3(0.0, -0.25 * push, 0.10 * push),
        hands: [vec3(0.12, -0.02, 0.36), vec3(-0.46, -0.05, 0.02)],
        elbows: [vec3(0.8, -1.0, 0.0), vec3(-0.6, -1.0, -0.4)],
        wrists: [vec2(0.3, 0.8); 2],
        feet: [
            vec3(0.10 - 0.34 * push, 0.06 * push, 0.14),
            vec3(-0.18 + 0.62 * push, 0.0, -0.08),
        ],
        toes: [vec2(-0.2, 0.0), vec2(-0.35, 0.15)],
    };
    if sign > 0.0 { pose.mirrored() } else { pose }
}

fn dragging(strain: f32) -> Pose {
    let heave = (strain * 13.6).sin();
    Pose {
        hips: vec3(0.0, 0.62 + 0.03 * heave, 0.10),
        lean: vec3(0.86 + 0.08 * heave, 0.14 * heave, 0.0),
        bow: vec3(0.0, -0.10 * heave, 0.05),
        gaze: vec3(-0.14, 0.0, 0.0),
        hands: [
            vec3(0.12, 0.02 + 0.06 * heave, 0.52),
            vec3(-0.18, -0.20, 0.40 - 0.10 * heave),
        ],
        elbows: [vec3(0.7, -1.0, 0.0), vec3(-0.8, -1.0, 0.0)],
        wrists: [vec2(0.3, 1.2); 2],
        feet: [vec3(0.20, 0.0, 0.36), vec3(-0.20, 0.0, -0.62)],
        toes: [vec2(0.1, 0.0), vec2(-0.25, 0.7)],
    }
}

fn coil(tackle: Tackle) -> Pose {
    let base = guard(0.0);
    match tackle {
        Tackle::Ankle => Pose {
            hips: vec3(0.0, 0.50, -0.16),
            lean: vec3(1.02, 0.0, 0.0),
            gaze: vec3(0.10, 0.0, 0.0),
            hands: [vec3(0.20, -0.30, 0.34), vec3(-0.20, -0.30, 0.34)],
            feet: [vec3(0.28, 0.0, 0.16), vec3(-0.28, 0.0, -0.34)],
            toes: [vec2(0.4, 0.0), vec2(-0.3, 0.55)],
            ..base
        },
        Tackle::Waist => Pose {
            hips: vec3(0.0, 0.80, -0.08),
            lean: vec3(0.34, 0.0, 0.0),
            hands: [vec3(0.50, 0.12, 0.14), vec3(-0.50, 0.12, 0.14)],
            elbows: [vec3(0.5, -1.0, -0.4), vec3(-0.5, -1.0, -0.4)],
            wrists: [vec2(0.5, 1.4); 2],
            ..base
        },
        Tackle::Dash => Pose {
            hips: vec3(0.0, 0.74, -0.14),
            lean: vec3(0.55, 0.75, 0.10),
            bow: vec3(0.0, 0.15, 0.0),
            hands: [vec3(0.10, -0.12, -0.10), vec3(0.02, -0.16, 0.18)],
            elbows: [vec3(0.5, 0.0, -1.0), vec3(-1.0, -0.4, 0.0)],
            feet: [vec3(0.20, 0.0, -0.44), vec3(-0.14, 0.0, 0.26)],
            toes: [vec2(0.8, 0.2), vec2(0.0, 0.0)],
            ..base
        },
    }
}

fn dive(tackle: Tackle) -> Pose {
    let base = guard(0.0);
    match tackle {
        Tackle::Ankle => Pose {
            hips: vec3(0.0, 0.36, 0.0),
            lean: vec3(1.38, 0.0, 0.0),
            gaze: vec3(-0.08, 0.0, 0.0),
            bow: vec3(-0.12, 0.0, 0.0),
            hands: [vec3(0.10, -0.14, 0.52), vec3(-0.10, -0.14, 0.52)],
            wrists: [vec2(0.0, 0.2); 2],
            feet: [vec3(0.16, 0.10, -0.80), vec3(-0.16, 0.0, -0.74)],
            toes: [vec2(0.0, 1.2), vec2(0.0, 1.1)],
            ..base
        },
        Tackle::Waist => Pose {
            hips: vec3(0.0, 0.72, 0.10),
            lean: vec3(0.70, 0.0, 0.0),
            hands: [vec3(0.18, -0.06, 0.48), vec3(-0.18, -0.06, 0.48)],
            elbows: [vec3(1.0, -0.3, 0.0), vec3(-1.0, -0.3, 0.0)],
            wrists: [vec2(-0.3, 0.4); 2],
            feet: [vec3(0.18, 0.0, 0.34), vec3(-0.18, 0.0, -0.48)],
            toes: [vec2(0.1, 0.0), vec2(-0.2, 0.6)],
            ..base
        },
        Tackle::Dash => Pose {
            hips: vec3(0.0, 0.74, 0.14),
            lean: vec3(0.72, 0.25, 0.0),
            hands: [vec3(0.02, 0.02, 0.50), vec3(-0.02, 0.02, 0.50)],
            elbows: [vec3(1.0, -0.6, 0.0), vec3(-1.0, -0.6, 0.0)],
            wrists: [vec2(0.9, 1.4); 2],
            feet: [vec3(0.16, 0.0, -0.56), vec3(-0.12, 0.0, 0.40)],
            toes: [vec2(0.3, 0.65), vec2(0.0, 0.0)],
            ..base
        },
    }
}

fn hold(tackle: Tackle, strain: f32) -> Pose {
    let tug = (strain * 11.0).sin() * 0.03;
    let base = dive(tackle);
    match tackle {
        Tackle::Ankle => Pose {
            hips: vec3(0.0, 0.27 + tug, -0.28),
            lean: vec3(1.30, 0.0, 0.0),
            feet: [vec3(0.24, 0.0, -0.95), vec3(-0.20, 0.0, -0.78)],
            ..base
        },
        Tackle::Waist | Tackle::Dash => Pose {
            hips: vec3(0.0, 0.62 + tug, -0.24),
            lean: vec3(0.86, 0.0, 0.0),
            feet: [vec3(0.24, 0.0, 0.02), vec3(-0.22, 0.0, -0.66)],
            ..base
        },
    }
}

fn sprawl() -> Pose {
    Pose {
        hips: vec3(0.0, 0.20, 0.0),
        lean: vec3(1.42, 0.0, 0.0),
        bow: vec3(-0.22, 0.0, 0.0),
        gaze: vec3(0.05, 0.0, 0.0),
        hands: [vec3(0.22, -0.18, 0.34), vec3(-0.22, -0.18, 0.34)],
        elbows: [vec3(1.0, 0.4, -0.2), vec3(-1.0, 0.4, -0.2)],
        wrists: [vec2(1.0, 1.4); 2],
        feet: [vec3(0.20, 0.03, -0.80), vec3(-0.16, 0.03, -0.82)],
        toes: [vec2(0.1, 1.3), vec2(-0.1, 1.3)],
    }
}

/// Legs gone, sitting on the mat, looking up at whoever just went past.
fn dropped(t: f32) -> Pose {
    let land = (t / 0.35).clamp(0.0, 1.0);
    Pose {
        hips: vec3(0.0, 0.62 - 0.46 * land * land, -0.22 * land),
        lean: vec3(-0.42 * land, 0.0, 0.0),
        bow: vec3(0.20, 0.0, 0.0),
        gaze: vec3(-0.22, 0.35, 0.0),
        hands: [vec3(0.20, -0.46, -0.24), vec3(-0.20, -0.46, -0.24)],
        elbows: [vec3(0.4, 0.2, -1.0), vec3(-0.4, 0.2, -1.0)],
        wrists: [vec2(1.1, 0.6); 2],
        feet: [vec3(0.22, 0.0, 0.46), vec3(-0.24, 0.0, 0.62)],
        toes: [vec2(0.35, -0.1), vec2(-0.35, -0.4)],
    }
}

pub fn flat_out() -> Pose {
    Pose {
        hips: vec3(0.0, 0.17, 0.0),
        lean: vec3(1.50, 0.0, 0.0),
        gaze: vec3(0.45, 0.6, 0.0),
        ..sprawl()
    }
}

pub fn roar(t: f32) -> Pose {
    let beat = (t * 7.0).sin() * 0.03;
    Pose {
        hips: vec3(0.0, 0.88 + beat, 0.0),
        lean: vec3(-0.06, 0.0, 0.0),
        bow: vec3(-0.16, 0.0, 0.0),
        gaze: vec3(-0.20, 0.0, 0.0),
        hands: [
            vec3(0.22, 0.10 + beat, 0.24),
            vec3(-0.22, 0.34 + beat, 0.16),
        ],
        elbows: [vec3(1.0, -0.8, 0.0), vec3(-1.0, -0.4, 0.0)],
        wrists: [vec2(-0.4, 0.0); 2],
        feet: [vec3(0.27, 0.0, 0.05), vec3(-0.27, 0.0, -0.05)],
        toes: [vec2(0.4, 0.0), vec2(-0.4, 0.0)],
    }
}

pub fn wait(t: f32, i: usize) -> Pose {
    let sway = (t * 1.6 + i as f32 * 1.7).sin();
    let mut pose = Pose::standing();
    pose.hips.x = sway * 0.02;
    match i % 3 {
        0 => {
            pose.hands = [vec3(0.10, -0.38, -0.02), vec3(-0.10, -0.38, -0.02)];
            pose.elbows = [vec3(1.0, 0.0, -0.6), vec3(-1.0, 0.0, -0.6)];
            pose.feet = [vec3(0.18, 0.0, 0.0), vec3(-0.18, 0.0, 0.0)];
        }
        1 => {
            pose.hips = vec3(0.0, 0.84, -0.12);
            pose.lean.x = 0.60;
            pose.gaze.x = 0.02;
            pose.hands = [vec3(0.06, -0.46, 0.20), vec3(-0.06, -0.46, 0.20)];
            pose.feet = [vec3(0.22, 0.0, 0.02), vec3(-0.22, 0.0, 0.02)];
        }
        _ => {
            pose.hands = [
                vec3(-0.10, -0.18 + sway.abs() * 0.05, 0.28),
                vec3(0.10, -0.18 + sway.abs() * 0.05, 0.28),
            ];
        }
    }
    pose
}

pub fn raider(state: RaiderState, speed: f32, time: f32, lean: Dodge, homeward: bool) -> Cue {
    match state {
        RaiderState::Free if homeward && speed > 1.5 => cue(sprint(), 12.0, true),
        RaiderState::Free => {
            let run = ((speed - 2.4) / 1.4).clamp(0.0, 0.55);
            cue(prowl(time, lean).mix(sprint(), run), 12.0, true)
        }
        RaiderState::Reaching { t, limb, .. } => {
            let phase = t / limb.seconds();
            let out = match limb {
                Limb::Hand => hand_touch(),
                Limb::Toe => toe_touch(),
            };
            if phase < 0.72 {
                cue(out, 30.0, false)
            } else {
                cue(prowl(time, Dodge::Side), 14.0, false)
            }
        }
        RaiderState::Dodging { kind, t, dir } => {
            let phase = t / kind.seconds();
            match kind {
                Dodge::Jump => cue(leap(phase), 34.0, false),
                Dodge::Duck => cue(dubki(phase), 26.0, false),
                Dodge::Side => cue(sidestep(phase, dir.x), 30.0, false),
            }
        }
        RaiderState::Held { t, .. } => cue(dragging(t), 16.0, false),
    }
}

pub fn defender(state: DefenderState, speed: f32, time: f32) -> Cue {
    match state {
        DefenderState::Guard => {
            let run = ((speed - 2.4) / 1.6).clamp(0.0, 0.6);
            cue(guard(time).mix(sprint(), run), 11.0, true)
        }
        DefenderState::Windup { tackle, .. } => cue(coil(tackle), 20.0, false),
        DefenderState::Lunge { tackle, .. } => cue(dive(tackle), 26.0, false),
        DefenderState::Sprawl { t } if t > 0.5 => cue(guard(time), 9.0, false),
        DefenderState::Sprawl { .. } => cue(sprawl(), 15.0, false),
        DefenderState::Broken { t } if t > 1.15 => cue(guard(time), 8.0, false),
        DefenderState::Broken { t } => cue(dropped(t), 18.0, false),
        DefenderState::Grip { tackle, .. } => cue(hold(tackle, time), 18.0, false),
    }
}

/// Where a gripping defender's hands close on the raider, in the raider's rest pose.
pub fn grip_points(tackle: Tackle) -> [Vec3; 2] {
    match tackle {
        Tackle::Ankle => [vec3(-0.16, 0.42, -0.05), vec3(-0.06, 0.30, 0.06)],
        Tackle::Waist => [vec3(-0.17, 1.04, 0.08), vec3(0.17, 1.04, 0.08)],
        Tackle::Dash => [vec3(-0.12, 1.28, -0.10), vec3(0.12, 1.28, -0.10)],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::athlete::pose::{Root, solve};
    use crate::athlete::skeleton::Bone;

    #[test]
    fn nobody_hunches() {
        let mut poses = vec![
            guard(0.3),
            sprint(),
            hand_touch(),
            toe_touch(),
            dropped(0.5),
            sprawl(),
            roar(0.2),
            dragging(0.4),
        ];
        poses.extend(Dodge::ALL.map(|d| prowl(0.2, d)));
        poses.extend(
            Tackle::ALL
                .into_iter()
                .flat_map(|t| [coil(t), dive(t), hold(t, 0.1)]),
        );
        poses.extend(
            [0.1, 0.5, 0.9]
                .into_iter()
                .flat_map(|t| [leap(t), dubki(t), sidestep(t, 1.0)]),
        );
        poses.extend((0..3).map(|i| wait(0.4, i)));
        for (i, pose) in poses.iter().enumerate() {
            let root = Root {
                pos: Vec3::ZERO,
                yaw: 0.0,
            };
            let rig = solve(pose, root, &[None; 2]);
            let lower = (rig.at(Bone::Chest) - rig.at(Bone::Hips)).normalize();
            let upper = (rig.at(Bone::Neck) - rig.at(Bone::Chest)).normalize();
            let bend = lower.dot(upper).acos().to_degrees();
            assert!(bend < 14.0, "pose {i} bends the back {bend} degrees");
        }
    }
}
