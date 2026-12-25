//! Athlete meshes grown from signed distance fields, polygonised once at load with surface nets.

use super::skeleton::{
    Bone, CHEST, HEAD, Hand, NECK, SPINE, ankle, arm_dir, elbow, hip, knee, leg_dir, shoulder,
    wrist,
};
use glam::{Vec3, vec3};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cloth {
    Skin = 0,
    Jersey = 1,
    Shorts = 2,
    Shoe = 3,
    Hair = 4,
    Face = 5,
    Pad = 6,
}

#[derive(Clone, Copy, Debug)]
pub struct Build {
    pub muscle: f32,
    pub girth: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Vertex {
    pub pos: Vec3,
    pub normal: Vec3,
    pub cloth: Cloth,
    pub bones: [u8; 4],
    pub weights: [u8; 4],
}

#[derive(Clone, Debug, Default)]
pub struct Mesh {
    pub vertices: Vec<Vertex>,
    pub indices: Vec<u32>,
}

impl Mesh {
    pub fn append(&mut self, other: Mesh) {
        let base = u32::try_from(self.vertices.len()).unwrap_or(0);
        self.vertices.extend(other.vertices);
        self.indices
            .extend(other.indices.into_iter().map(|i| i + base));
    }
}

#[derive(Clone, Copy, Debug)]
struct Blob {
    a: Vec3,
    b: Vec3,
    ra: f32,
    rb: f32,
    squash: Vec3,
}

impl Blob {
    fn limb(a: Vec3, b: Vec3, ra: f32, rb: f32) -> Self {
        Blob {
            a,
            b,
            ra,
            rb,
            squash: Vec3::ONE,
        }
    }

    fn ball(c: Vec3, r: Vec3) -> Self {
        let m = r.max_element();
        Blob {
            a: c,
            b: c,
            ra: m,
            rb: m,
            squash: r / m,
        }
    }

    fn grown(mut self, by: f32) -> Self {
        self.ra += by;
        self.rb += by;
        self
    }

    fn distance(&self, p: Vec3) -> f32 {
        let q = (p - self.a) / self.squash;
        let axis = (self.b - self.a) / self.squash;
        let t = if axis == Vec3::ZERO {
            0.0
        } else {
            (q.dot(axis) / axis.length_squared()).clamp(0.0, 1.0)
        };
        let d = (q - axis * t).length() - (self.ra + (self.rb - self.ra) * t);
        d * self.squash.min_element().max(0.6)
    }
}

fn smooth_min(a: f32, b: f32, k: f32) -> f32 {
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}

fn union(blobs: &[Blob], p: Vec3, k: f32) -> f32 {
    blobs
        .iter()
        .fold(1.0, |d, b| smooth_min(d, b.distance(p), k))
}

fn torso(build: Build) -> Vec<Blob> {
    let (m, g) = (build.muscle, build.girth);
    let mut blobs = vec![
        Blob::ball(vec3(0.0, 0.965, -0.005), vec3(0.150 * g, 0.105, 0.108 * g)),
        Blob::ball(vec3(0.0, 1.09, 0.0), vec3(0.128 * g, 0.14, 0.094 * g)),
        Blob::ball(vec3(0.0, 1.27, -0.005), vec3(0.158 * g, 0.18, 0.112 * g)),
        Blob::limb(
            vec3(-0.115, 1.43, -0.02),
            vec3(0.115, 1.43, -0.02),
            0.062 * m,
            0.062 * m,
        ),
        Blob::limb(
            NECK - Vec3::Y * 0.05,
            HEAD + Vec3::Y * 0.03,
            0.056 * m,
            0.05 * m,
        ),
    ];
    for side in Hand::BOTH {
        let s = side.sign();
        blobs.extend([
            Blob::ball(vec3(0.074 * s, 1.355, 0.058), vec3(0.082, 0.058, 0.046) * m),
            Blob::ball(vec3(0.105 * s, 1.30, -0.045), vec3(0.070, 0.12, 0.062) * m),
            Blob::ball(vec3(0.074 * s, 0.905, -0.052), vec3(0.086, 0.09, 0.082) * g),
            Blob::limb(
                vec3(0.02 * s, 1.545, -0.03),
                vec3(0.15 * s, 1.462, -0.022),
                0.040 * m,
                0.042 * m,
            ),
        ]);
    }
    blobs
}

fn arm(side: Hand, build: Build) -> Vec<Blob> {
    let m = build.muscle;
    let (s, e, w, d) = (shoulder(side), elbow(side), wrist(side), arm_dir(side));
    vec![
        Blob::ball(s + d * 0.025, vec3(0.068, 0.068, 0.066) * m),
        Blob::limb(s, e, 0.050 * m, 0.038 * m),
        Blob::limb(
            s + d * 0.10 + Vec3::Z * 0.012,
            s + d * 0.19 + Vec3::Z * 0.012,
            0.046 * m,
            0.040 * m,
        ),
        Blob::limb(e, w, 0.039 * m, 0.0265),
        Blob::limb(e + d * 0.045, e + d * 0.10, 0.045 * m, 0.040 * m),
    ]
}

fn leg(side: Hand, build: Build) -> Vec<Blob> {
    let m = build.muscle;
    let (h, k, a, d) = (hip(side), knee(side), ankle(side), leg_dir(side));
    vec![
        Blob::limb(h, k, 0.086 * build.girth.max(m), 0.052 * m),
        Blob::limb(
            h + d * 0.12 + Vec3::Z * 0.022,
            h + d * 0.30 + Vec3::Z * 0.022,
            0.072 * m,
            0.060 * m,
        ),
        Blob::ball(k + Vec3::Z * 0.012, vec3(0.050, 0.056, 0.050)),
        Blob::limb(k, a, 0.049 * m, 0.034),
        Blob::limb(
            k + d * 0.075 - Vec3::Z * 0.020,
            k + d * 0.16 - Vec3::Z * 0.018,
            0.052 * m,
            0.046 * m,
        ),
    ]
}

fn hand(side: Hand) -> Vec<Blob> {
    let (w, d) = (wrist(side), arm_dir(side));
    let palm = vec3(-0.6 * side.sign(), -0.8, 0.0);
    let at =
        |along: f32, across: f32, inward: f32| w + d * along + Vec3::Z * across + palm * inward;
    let mut blobs = vec![
        Blob::limb(w - d * 0.02, w + d * 0.03, 0.0265, 0.027),
        Blob::limb(
            at(0.045, -0.018, 0.0),
            at(0.082, -0.026, 0.0),
            0.021,
            0.0175,
        ),
        Blob::limb(at(0.045, 0.012, 0.0), at(0.085, 0.022, 0.0), 0.022, 0.0175),
        Blob::limb(
            at(0.030, 0.022, 0.004),
            at(0.066, 0.058, 0.012),
            0.017,
            0.0125,
        ),
        Blob::limb(
            at(0.066, 0.058, 0.012),
            at(0.098, 0.070, 0.016),
            0.0125,
            0.0105,
        ),
    ];
    for (across, spread, length) in [
        (0.030, 0.016, 0.076),
        (0.010, 0.004, 0.086),
        (-0.011, -0.008, 0.079),
        (-0.030, -0.021, 0.062),
    ] {
        let mid = at(0.088 + length * 0.52, across + spread * 0.55, 0.004);
        let tip = at(0.088 + length, across + spread, 0.018);
        blobs.push(Blob::limb(at(0.080, across, 0.0), mid, 0.0125, 0.0112));
        blobs.push(Blob::limb(mid, tip, 0.0112, 0.0092));
    }
    blobs
}

fn head() -> Vec<Blob> {
    let mut blobs = vec![
        Blob::ball(vec3(0.0, 1.752, -0.014), vec3(0.084, 0.100, 0.100)),
        Blob::ball(vec3(0.0, 1.700, 0.022), vec3(0.071, 0.080, 0.066)),
        Blob::ball(vec3(0.0, 1.654, 0.040), vec3(0.048, 0.042, 0.043)),
        Blob::ball(vec3(0.0, 1.628, 0.058), vec3(0.023, 0.017, 0.020)),
        Blob::limb(
            vec3(0.0, 1.712, 0.083),
            vec3(0.0, 1.690, 0.094),
            0.006,
            0.0085,
        ),
        Blob::limb(HEAD - Vec3::Y * 0.03, HEAD + Vec3::Y * 0.06, 0.048, 0.050),
    ];
    for side in Hand::BOTH {
        let s = side.sign();
        blobs.push(Blob::ball(
            vec3(0.084 * s, 1.708, -0.012),
            vec3(0.010, 0.030, 0.018),
        ));
    }
    blobs
}

fn shoe(side: Hand) -> Vec<Blob> {
    let s = side.sign();
    let a = ankle(side);
    let at = |x: f32, y: f32, z: f32| vec3(a.x + x * s, y, a.z + z);
    vec![
        Blob::limb(at(0.0, 0.115, 0.0), at(0.0, 0.05, -0.012), 0.041, 0.043),
        Blob::limb(at(0.0, 0.068, 0.02), at(0.008, 0.042, 0.125), 0.044, 0.038),
        Blob::limb(
            at(0.008, 0.036, 0.10),
            at(0.014, 0.032, 0.172),
            0.040,
            0.030,
        ),
        Blob::limb(at(0.0, 0.030, -0.03), at(0.010, 0.026, 0.15), 0.036, 0.036),
    ]
}

struct Sculpture<'a> {
    cloth: Cloth,
    field: Box<dyn Fn(Vec3) -> f32 + 'a>,
    lo: Vec3,
    hi: Vec3,
    cell: f32,
}

fn jersey_field(build: Build) -> impl Fn(Vec3) -> f32 {
    let shorts = shorts_shape(build);
    let mut trunk: Vec<Blob> = torso(build).into_iter().map(|b| b.grown(0.016)).collect();
    trunk.push(Blob::ball(
        vec3(0.0, 1.03, -0.004),
        vec3(0.150, 0.17, 0.118) * build.girth,
    ));
    let sleeves = Hand::BOTH.map(|side| {
        let (s, d) = (shoulder(side), arm_dir(side));
        [
            Blob::ball(s + d * 0.02, vec3(0.076, 0.076, 0.073) * build.muscle),
            Blob::limb(s, s + d * 0.17, 0.066 * build.muscle, 0.064 * build.muscle),
        ]
    });
    move |p| {
        let neck = vec3(p.x, (p.y - 1.545) * 0.85, p.z + 0.004).length() - 0.066;
        let body = smooth_min(union(&trunk, p, 0.05), shorts(p) - 0.013, 0.04)
            .max(0.875 - p.y)
            .max(-neck);
        Hand::BOTH.iter().fold(body, |d, &side| {
            let cut = (p - shoulder(side)).dot(arm_dir(side)) - 0.158;
            let sleeve = union(&sleeves[side.index()], p, 0.03).max(cut).max(-neck);
            smooth_min(d, sleeve, 0.045)
        })
    }
}

fn shorts_field(build: Build) -> impl Fn(Vec3) -> f32 {
    let shape = shorts_shape(build);
    move |p| shape(p).max(0.628 - p.y + p.x.abs() * 0.12).max(p.y - 1.05)
}

fn shorts_shape(build: Build) -> impl Fn(Vec3) -> f32 {
    let hips: Vec<Blob> = torso(build)
        .into_iter()
        .filter(|b| b.a.y < 1.0)
        .map(|b| b.grown(0.010))
        .collect();
    let legs = Hand::BOTH.map(|side| {
        let (h, d) = (hip(side), leg_dir(side));
        let out = vec3(0.010 * side.sign(), 0.0, 0.004);
        Blob::limb(
            h,
            h + d * 0.36 + out,
            0.098 * build.girth.max(build.muscle),
            0.096 * build.muscle,
        )
    });
    move |p| {
        let legs = legs[0].distance(p).min(legs[1].distance(p));
        smooth_min(union(&hips, p, 0.05), legs, 0.03)
    }
}

fn knee_pad(side: Hand, build: Build) -> impl Fn(Vec3) -> f32 {
    let (k, d) = (knee(side), leg_dir(side));
    let m = build.muscle;
    let pad = Blob::limb(k - d * 0.06, k + d * 0.055, 0.073 * m, 0.067 * m);
    move |p| {
        let along = (p - k).dot(d);
        pad.distance(p).max(along - 0.075).max(-0.085 - along)
    }
}

/// Weights along one chain of joints: a blend zone at each joint, routed through the
/// half-rotation bone so that bent knees and elbows keep their volume.
fn chain_weights(
    p: Vec3,
    joints: &[(Vec3, Vec3, f32)],
    bones: &[&[(Bone, f32)]],
) -> Vec<(Bone, f32)> {
    let mut out: Vec<(Bone, f32)> = bones[0].to_vec();
    for (i, &(joint, dir, radius)) in joints.iter().enumerate() {
        let t = (((p - joint).dot(dir) / radius) * 0.5 + 0.5).clamp(0.0, 1.0);
        let t = t * t * (3.0 - 2.0 * t);
        if t <= 0.0 {
            break;
        }
        for w in &mut out {
            w.1 *= 1.0 - t;
        }
        out.extend(bones[i + 1].iter().map(|&(b, w)| (b, w * t)));
    }
    out
}

fn through_half(
    weights: Vec<(Bone, f32)>,
    parent: Bone,
    child: Bone,
    half: Bone,
) -> Vec<(Bone, f32)> {
    let share = |b: Bone| -> f32 { weights.iter().filter(|w| w.0 == b).map(|w| w.1).sum() };
    let (a, c) = (share(parent), share(child));
    let middle = 2.0 * a.min(c);
    let mut out: Vec<(Bone, f32)> = weights
        .iter()
        .copied()
        .filter(|w| w.0 != parent && w.0 != child)
        .collect();
    out.extend([
        (parent, a - middle * 0.5),
        (child, c - middle * 0.5),
        (half, middle),
    ]);
    out
}

fn torso_weights(p: Vec3) -> Vec<(Bone, f32)> {
    let mut weights = chain_weights(
        p,
        &[
            (SPINE, Vec3::Y, 0.09),
            (CHEST, Vec3::Y, 0.10),
            (NECK, Vec3::Y, 0.035),
            (HEAD, Vec3::Y, 0.03),
        ],
        &[
            &[(Bone::Hips, 1.0)],
            &[(Bone::Spine, 1.0)],
            &[(Bone::Chest, 1.0)],
            &[(Bone::Neck, 1.0)],
            &[(Bone::Head, 1.0)],
        ],
    );
    let side = if p.x > 0.0 { Bone::ClavL } else { Bone::ClavR };
    let share =
        ((p.x.abs() - 0.05) / 0.12).clamp(0.0, 1.0) * ((p.y - 1.30) / 0.13).clamp(0.0, 1.0) * 0.85;
    let chest: f32 = weights
        .iter()
        .filter(|w| w.0 == Bone::Chest)
        .map(|w| w.1)
        .sum();
    for w in &mut weights {
        if w.0 == Bone::Chest {
            w.1 = chest * (1.0 - share);
        }
    }
    weights.push((side, chest * share));
    weights
}

/// `clinging` is how much of the leg's pull this layer feels: a loose shirt rides on the hips.
fn skin_weights(p: Vec3, build: Build, clinging: f32) -> Vec<(Bone, f32)> {
    let side = if p.x > 0.0 { Hand::Left } else { Hand::Right };
    let near = |d: f32| (-d.max(0.0) * 34.0).exp();
    let trunk = near(union(&torso(build), p, 0.03));
    let [_, upper, elbow_half, fore, palm] = side.arm();
    let [groin, thigh, knee_half, shin, foot] = side.leg();

    let ramp = |x: f32, from: f32, to: f32| ((x - from) / (to - from)).clamp(0.0, 1.0);
    let along = (p - shoulder(side)).dot(arm_dir(side));
    let by_arm = near(union(&arm(side, build), p, 0.03));
    let arm_share = by_arm * ramp(along, -0.045, 0.065);
    let down = (p - hip(side)).dot(leg_dir(side));
    let by_leg = near(union(&leg(side, build), p, 0.03)) * clinging;
    let leg_share = by_leg * ramp(down, -0.05, 0.08);
    let trunk =
        trunk * (1.0 - by_leg * ramp(down, 0.02, 0.12)) * (1.0 - by_arm * ramp(along, 0.02, 0.11));
    let total = (trunk + arm_share + leg_share).max(1e-6);

    let arm_chain = through_half(
        chain_weights(
            p,
            &[
                (elbow(side), arm_dir(side), 0.055),
                (wrist(side), arm_dir(side), 0.022),
            ],
            &[&[(upper, 1.0)], &[(fore, 1.0)], &[(palm, 1.0)]],
        ),
        upper,
        fore,
        elbow_half,
    );
    let leg_chain = through_half(
        chain_weights(
            p,
            &[
                (knee(side), leg_dir(side), 0.075),
                (ankle(side) + Vec3::Y * 0.02, leg_dir(side), 0.03),
            ],
            &[&[(thigh, 1.0)], &[(shin, 1.0)], &[(foot, 1.0)]],
        ),
        thigh,
        shin,
        knee_half,
    );
    let mut out: Vec<(Bone, f32)> = torso_weights(p)
        .into_iter()
        .map(|(b, w)| (b, w * trunk / total))
        .collect();
    out.extend(
        arm_chain
            .into_iter()
            .map(|(b, w)| (b, w * arm_share / total)),
    );
    out.extend(
        leg_chain
            .into_iter()
            .map(|(b, w)| (b, w * leg_share / total)),
    );
    let hip_mix = 2.0 * (leg_share / total).min(trunk / total);
    let groin_share = hip_mix * 0.5;
    for w in &mut out {
        w.1 *= 1.0 - groin_share;
    }
    out.push((groin, groin_share));
    out
}

fn quantise(mut weights: Vec<(Bone, f32)>) -> ([u8; 4], [u8; 4]) {
    weights.retain(|w| w.1 > 0.004);
    weights.sort_by(|a, b| b.1.total_cmp(&a.1));
    weights.truncate(4);
    let total: f32 = weights.iter().map(|w| w.1).sum::<f32>().max(1e-6);
    let mut bones = [0; 4];
    let mut shares = [0_u8; 4];
    for (i, (bone, w)) in weights.iter().enumerate() {
        bones[i] = *bone as u8;
        shares[i] = (w / total * 255.0) as u8;
    }
    let spare = 255 - shares.iter().map(|&s| u32::from(s)).sum::<u32>();
    shares[0] = shares[0].saturating_add(u8::try_from(spare).unwrap_or(0));
    (bones, shares)
}

fn surface_nets(s: &Sculpture, weigh: &dyn Fn(Vec3) -> ([u8; 4], [u8; 4])) -> Mesh {
    let size = ((s.hi - s.lo) / s.cell).ceil();
    let (nx, ny, nz) = (
        size.x as usize + 1,
        size.y as usize + 1,
        size.z as usize + 1,
    );
    let at = |x: usize, y: usize, z: usize| s.lo + vec3(x as f32, y as f32, z as f32) * s.cell;
    let id = |x: usize, y: usize, z: usize| (z * ny + y) * nx + x;
    let mut values = vec![1.0_f32; nx * ny * nz];
    for z in 0..nz {
        for y in 0..ny {
            let mut x = 0;
            while x < nx {
                let d = (s.field)(at(x, y, z));
                values[id(x, y, z)] = d;
                let skip = ((d.abs() * 0.6 / s.cell) as usize).clamp(1, 8);
                for k in 1..skip.min(nx - x) {
                    values[id(x + k, y, z)] = d;
                }
                x += skip;
            }
        }
    }
    let mut mesh = Mesh::default();
    let mut slots = vec![u32::MAX; values.len()];
    for z in 0..nz - 1 {
        for y in 0..ny - 1 {
            for x in 0..nx - 1 {
                let mut sum = Vec3::ZERO;
                let mut crossings = 0.0;
                for (a, b) in EDGES {
                    let corner = |c: usize| (c & 1, (c >> 1) & 1, (c >> 2) & 1);
                    let (ax, ay, az) = corner(a);
                    let (bx, by, bz) = corner(b);
                    let va = values[id(x + ax, y + ay, z + az)];
                    let vb = values[id(x + bx, y + by, z + bz)];
                    if (va < 0.0) != (vb < 0.0) {
                        let t = va / (va - vb);
                        sum += at(x + ax, y + ay, z + az).lerp(at(x + bx, y + by, z + bz), t);
                        crossings += 1.0;
                    }
                }
                if crossings == 0.0 {
                    continue;
                }
                let p = sum / crossings;
                let e = s.cell * 0.5;
                let slope = |axis: Vec3| (s.field)(p + axis * e) - (s.field)(p - axis * e);
                let normal =
                    vec3(slope(Vec3::X), slope(Vec3::Y), slope(Vec3::Z)).normalize_or(Vec3::Y);
                let (bones, weights) = weigh(p);
                slots[id(x, y, z)] = u32::try_from(mesh.vertices.len()).unwrap_or(u32::MAX);
                mesh.vertices.push(Vertex {
                    pos: p,
                    normal,
                    cloth: s.cloth,
                    bones,
                    weights,
                });
            }
        }
    }
    for z in 1..nz - 1 {
        for y in 1..ny - 1 {
            for x in 1..nx - 1 {
                let v0 = values[id(x, y, z)] < 0.0;
                let mut quad = |v1: bool, q: [u32; 4]| {
                    if v0 != v1 && q.iter().all(|&i| i != u32::MAX) {
                        let [a, b, c, d] = q;
                        mesh.indices.extend(if v0 {
                            [a, b, c, a, c, d]
                        } else {
                            [a, c, b, a, d, c]
                        });
                    }
                };
                quad(
                    values[id(x + 1, y, z)] < 0.0,
                    [
                        slots[id(x, y - 1, z - 1)],
                        slots[id(x, y, z - 1)],
                        slots[id(x, y, z)],
                        slots[id(x, y - 1, z)],
                    ],
                );
                quad(
                    values[id(x, y + 1, z)] < 0.0,
                    [
                        slots[id(x - 1, y, z - 1)],
                        slots[id(x - 1, y, z)],
                        slots[id(x, y, z)],
                        slots[id(x, y, z - 1)],
                    ],
                );
                quad(
                    values[id(x, y, z + 1)] < 0.0,
                    [
                        slots[id(x - 1, y - 1, z)],
                        slots[id(x, y - 1, z)],
                        slots[id(x, y, z)],
                        slots[id(x - 1, y, z)],
                    ],
                );
            }
        }
    }
    mesh
}

const EDGES: [(usize, usize); 12] = [
    (0, 1),
    (2, 3),
    (4, 5),
    (6, 7),
    (0, 2),
    (1, 3),
    (4, 6),
    (5, 7),
    (0, 4),
    (1, 5),
    (2, 6),
    (3, 7),
];

fn rigid(bone: Bone) -> impl Fn(Vec3) -> ([u8; 4], [u8; 4]) {
    move |_| ([bone as u8, 0, 0, 0], [255, 0, 0, 0])
}

fn drop_hidden(mesh: &mut Mesh, cover: &dyn Fn(Vec3) -> f32, depth: f32) {
    let hidden: Vec<bool> = mesh
        .vertices
        .iter()
        .map(|v| cover(v.pos) < -depth)
        .collect();
    mesh.indices = mesh
        .indices
        .as_chunks::<3>()
        .0
        .iter()
        .filter(|t| !t.iter().all(|&i| hidden[i as usize]))
        .flatten()
        .copied()
        .collect();
}

pub fn sculpt(build: Build, detail: f32) -> Mesh {
    let jersey = jersey_field(build);
    let shorts = shorts_field(build);
    let mut limbs: Vec<Blob> = torso(build);
    for side in Hand::BOTH {
        limbs.extend(arm(side, build));
        limbs.extend(leg(side, build));
    }
    let mut skin_blobs = limbs;
    skin_blobs.retain(|b| b.a.y > 0.0);
    let weigh = |p: Vec3| quantise(skin_weights(p, build, 1.0));
    let drape = |p: Vec3| quantise(skin_weights(p, build, 0.12));

    let mut skin = surface_nets(
        &Sculpture {
            cloth: Cloth::Skin,
            field: Box::new(|p| {
                let near = |side: Hand| {
                    let split = p.x * side.sign();
                    if split > -0.02 {
                        union(&leg(side, build), p, 0.03)
                    } else {
                        1.0
                    }
                };
                let legs = near(Hand::Left).min(near(Hand::Right));
                let upper = Hand::BOTH
                    .iter()
                    .fold(union(&torso(build), p, 0.05), |d, &side| {
                        if p.x * side.sign() > 0.05 {
                            smooth_min(d, union(&arm(side, build), p, 0.022), 0.03)
                        } else {
                            d
                        }
                    });
                smooth_min(upper, legs, 0.03).max(0.10 - p.y)
            }),
            lo: vec3(-0.70, 0.08, -0.20),
            hi: vec3(0.70, 1.66, 0.20),
            cell: 0.0155 * detail,
        },
        &weigh,
    );
    let pads = Hand::BOTH.map(|side| knee_pad(side, build));
    let covered = |p: Vec3| {
        let cuff = Hand::BOTH.map(|side| {
            let past = (p - shoulder(side)).dot(arm_dir(side)) - 0.128;
            if p.x * side.sign() > 0.22 { past } else { -1.0 }
        });
        let neck = vec3(p.x, (p.y - 1.545) * 0.85, p.z + 0.004).length() - 0.090;
        let shirt = jersey(p).max(cuff[0]).max(cuff[1]).max(-neck);
        let hem = 0.665 - p.y + p.x.abs() * 0.12;
        let cloth = shirt.min(shorts(p).max(hem));
        cloth.min(pads[0](p)).min(pads[1](p))
    };
    drop_hidden(&mut skin, &covered, 0.002);

    let mut mesh = skin;
    mesh.append(surface_nets(
        &Sculpture {
            cloth: Cloth::Jersey,
            field: Box::new(&jersey),
            lo: vec3(-0.42, 0.85, -0.20),
            hi: vec3(0.42, 1.58, 0.20),
            cell: 0.015 * detail,
        },
        &drape,
    ));
    mesh.append(surface_nets(
        &Sculpture {
            cloth: Cloth::Shorts,
            field: Box::new(&shorts),
            lo: vec3(-0.26, 0.60, -0.20),
            hi: vec3(0.26, 1.10, 0.20),
            cell: 0.015 * detail,
        },
        &weigh,
    ));
    let skull = head();
    mesh.append(surface_nets(
        &Sculpture {
            cloth: Cloth::Face,
            field: Box::new(|p| union(&skull, p, 0.024).max(1.575 - p.y)),
            lo: vec3(-0.115, 1.56, -0.14),
            hi: vec3(0.115, 1.88, 0.13),
            cell: 0.0085 * detail,
        },
        &|p| quantise(torso_weights(p)),
    ));
    for side in Hand::BOTH {
        let blobs = hand(side);
        let (a, b) = (
            wrist(side) - arm_dir(side) * 0.05,
            wrist(side) + arm_dir(side) * 0.21,
        );
        let [.., palm] = side.arm();
        mesh.append(surface_nets(
            &Sculpture {
                cloth: Cloth::Skin,
                field: Box::new(move |p| union(&blobs, p, 0.010)),
                lo: a.min(b) - vec3(0.05, 0.05, 0.085),
                hi: a.max(b) + vec3(0.05, 0.05, 0.10),
                cell: 0.0072 * detail,
            },
            &rigid(palm),
        ));
        let blobs = shoe(side);
        let [.., foot] = side.leg();
        let a = ankle(side);
        mesh.append(surface_nets(
            &Sculpture {
                cloth: Cloth::Shoe,
                field: Box::new(move |p| union(&blobs, p, 0.02).max(0.004 - p.y)),
                lo: vec3(a.x - 0.08, -0.02, a.z - 0.10),
                hi: vec3(a.x + 0.09, 0.18, a.z + 0.24),
                cell: 0.0115 * detail,
            },
            &rigid(foot),
        ));
        let k = knee(side);
        mesh.append(surface_nets(
            &Sculpture {
                cloth: Cloth::Pad,
                field: Box::new(&pads[side.index()]),
                lo: k - vec3(0.09, 0.12, 0.09),
                hi: k + vec3(0.09, 0.12, 0.09),
                cell: 0.0135 * detail,
            },
            &weigh,
        ));
    }
    mesh
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HairStyle {
    pub seed: u32,
    pub length: f32,
    pub lift: f32,
    pub sweep: f32,
    pub fringe: f32,
    pub tail: bool,
}

pub fn hair(style: HairStyle) -> Mesh {
    let skull_centre = vec3(0.0, 1.755, -0.016);
    let skull_size = vec3(0.092, 0.107, 0.108);
    let hairline = move |p: Vec3| {
        let front = 1.785 - (p.x.abs() * 0.12);
        let side = 1.712;
        let back = 1.655;
        let f = ((p.z + 0.01) / 0.07).clamp(-1.0, 1.0);
        let y = if f > 0.0 {
            side + (front - side) * f
        } else {
            side + (back - side) * -f
        };
        y - p.y
    };
    let cap = Blob::ball(skull_centre, skull_size);
    let mut mesh = surface_nets(
        &Sculpture {
            cloth: Cloth::Hair,
            field: Box::new(move |p| cap.distance(p).max(hairline(p))),
            lo: vec3(-0.12, 1.63, -0.15),
            hi: vec3(0.12, 1.89, 0.13),
            cell: 0.010,
        },
        &rigid(Bone::Head),
    );
    let mut rng = saans_play::Rng::new(style.seed);
    let rings = [
        (0.16, 4, 1.0),
        (0.55, 7, 1.08),
        (0.92, 9, 1.0),
        (1.25, 10, 0.78),
    ];
    for (tilt, count, scale) in rings {
        for i in 0..count {
            let turn = (i as f32 + rng.range(-0.25, 0.25)) / count as f32 * std::f32::consts::TAU;
            let out = vec3(
                turn.sin() * f32::sin(tilt),
                f32::cos(tilt),
                turn.cos() * f32::sin(tilt),
            );
            let root = skull_centre + out * skull_size * 0.93;
            if hairline(root) > 0.004 {
                continue;
            }
            let facing = out.z.max(0.0);
            let fall = vec3(out.x * 0.6, -1.0, out.z * 0.55).normalize();
            let flow = (out * style.lift
                + fall * (1.0 - style.lift) * (0.35 + tilt * 0.55)
                + vec3(style.sweep, 0.0, 0.0)
                + vec3(0.0, 0.0, -0.35) * (1.0 - facing))
                .normalize();
            let reach = style.length
                * scale
                * rng.range(0.8, 1.2)
                * if facing > 0.55 && tilt > 0.6 {
                    style.fringe
                } else {
                    1.0
                };
            clump(
                &mut mesh,
                root,
                flow,
                out,
                reach,
                0.030 * rng.range(0.85, 1.2),
            );
        }
    }
    if style.tail {
        for i in 0..5 {
            let sway = (i as f32 - 2.0) * 0.014;
            clump(
                &mut mesh,
                vec3(sway * 0.5, 1.80, -0.11),
                vec3(sway * 6.0, -0.35, -1.0).normalize(),
                vec3(0.0, 0.5, -1.0).normalize(),
                0.17 + 0.02 * (2.0 - (i as f32 - 2.0).abs()),
                0.026,
            );
        }
    }
    mesh
}

fn clump(mesh: &mut Mesh, root: Vec3, flow: Vec3, out: Vec3, length: f32, width: f32) {
    const SIDES: usize = 5;
    const RINGS: usize = 4;
    let side = flow.cross(out).normalize_or(Vec3::X);
    let base = u32::try_from(mesh.vertices.len()).unwrap_or(0);
    let (bones, weights) = rigid(Bone::Head)(root);
    let mut push = |pos: Vec3, normal: Vec3| {
        mesh.vertices.push(Vertex {
            pos,
            normal,
            cloth: Cloth::Hair,
            bones,
            weights,
        });
    };
    let spine = |t: f32| {
        root - out * 0.012
            + (flow * t + out * (0.22 * t * (1.0 - t))) * length
            + Vec3::NEG_Y * (0.16 * t * t * length)
    };
    for ring in 0..RINGS {
        let t = ring as f32 / RINGS as f32;
        let w = width * (1.0 - t).powf(0.7);
        for s in 0..SIDES {
            let a = s as f32 / SIDES as f32 * std::f32::consts::TAU;
            let n = side * a.cos() + side.cross(flow) * a.sin() * 0.42;
            push(spine(t) + n * w, n.normalize_or(out));
        }
    }
    push(spine(1.0), flow);
    let index = |ring: usize, s: usize| base + u32::try_from(ring * SIDES + s % SIDES).unwrap_or(0);
    for ring in 0..RINGS - 1 {
        for s in 0..SIDES {
            let (a, b, c, d) = (
                index(ring, s),
                index(ring, s + 1),
                index(ring + 1, s + 1),
                index(ring + 1, s),
            );
            mesh.indices.extend([a, c, b, a, d, c]);
        }
    }
    let tip = base + u32::try_from(RINGS * SIDES).unwrap_or(0);
    for s in 0..SIDES {
        mesh.indices
            .extend([index(RINGS - 1, s), tip, index(RINGS - 1, s + 1)]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BUILD: Build = Build {
        muscle: 1.0,
        girth: 1.0,
    };

    #[test]
    fn meshes_face_outward_and_weights_sum_to_one() {
        for mesh in [
            sculpt(BUILD, 1.0),
            hair(HairStyle {
                seed: 3,
                length: 0.09,
                lift: 0.6,
                sweep: 0.1,
                fringe: 1.0,
                tail: true,
            }),
        ] {
            println!(
                "{} verts {} tris",
                mesh.vertices.len(),
                mesh.indices.len() / 3
            );
            let mut agree = 0;
            for t in mesh.indices.as_chunks::<3>().0 {
                let [a, b, c] = t.map(|i| mesh.vertices[i as usize]);
                let face = (b.pos - a.pos).cross(c.pos - a.pos);
                agree += usize::from(face.dot(a.normal + b.normal + c.normal) >= 0.0);
            }
            assert!(agree * 100 >= mesh.indices.len() / 3 * 98, "{agree}");
            for v in &mesh.vertices {
                assert_eq!(v.weights.iter().map(|&w| u32::from(w)).sum::<u32>(), 255);
            }
        }
    }
}
