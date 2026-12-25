use super::device::{Field, Geometry, Result, bytes};
use glam::{Vec3, vec3};
use saans_play::Rng;
use web_sys::WebGl2RenderingContext as Gl;

pub const FIELDS: [Field; 4] = [
    Field::Floats(3),
    Field::Floats(3),
    Field::Floats(2),
    Field::Floats(1),
];

const PLAIN: f32 = 0.0;
const BOARD: f32 = 1.0;
const CROWD: f32 = 2.0;

struct Builder {
    data: Vec<f32>,
}

impl Builder {
    fn quad(&mut self, corners: [Vec3; 4], color: Vec3, uv: [f32; 4], kind: f32) {
        let [u0, v0, u1, v1] = uv;
        let uvs = [[u1, v1], [u0, v1], [u0, v0], [u1, v0]];
        for i in [0, 1, 2, 0, 2, 3] {
            self.data.extend(corners[i].to_array());
            self.data.extend(color.to_array());
            self.data.extend(uvs[i]);
            self.data.push(kind);
        }
    }

    fn slab(&mut self, lo: Vec3, hi: Vec3, color: Vec3) {
        let c = |x: bool, y: bool, z: bool| {
            vec3(
                if x { hi.x } else { lo.x },
                if y { hi.y } else { lo.y },
                if z { hi.z } else { lo.z },
            )
        };
        let faces = [
            (
                [
                    (false, false, true),
                    (true, false, true),
                    (true, true, true),
                    (false, true, true),
                ],
                0.85,
            ),
            (
                [
                    (true, false, false),
                    (false, false, false),
                    (false, true, false),
                    (true, true, false),
                ],
                0.85,
            ),
            (
                [
                    (true, false, true),
                    (true, false, false),
                    (true, true, false),
                    (true, true, true),
                ],
                0.7,
            ),
            (
                [
                    (false, false, false),
                    (false, false, true),
                    (false, true, true),
                    (false, true, false),
                ],
                0.7,
            ),
            (
                [
                    (false, true, true),
                    (true, true, true),
                    (true, true, false),
                    (false, true, false),
                ],
                1.0,
            ),
        ];
        for (corners, light) in faces {
            self.quad(
                corners.map(|(x, y, z)| c(x, y, z)),
                color * light,
                [0.0, 0.0, 1.0, 1.0],
                PLAIN,
            );
        }
    }
}

struct Stand {
    front: Vec3,
    along: Vec3,
    back: Vec3,
    half: f32,
}

pub fn build(gl: &Gl) -> Result<Geometry> {
    let mut b = Builder { data: vec![] };
    let mut rng = Rng::new(77);
    let stands = [
        Stand {
            front: vec3(9.0, 0.0, 0.0),
            along: Vec3::NEG_Z,
            back: Vec3::X,
            half: 12.0,
        },
        Stand {
            front: vec3(-9.0, 0.0, 0.0),
            along: Vec3::Z,
            back: Vec3::NEG_X,
            half: 12.0,
        },
        Stand {
            front: vec3(0.0, 0.0, 11.5),
            along: Vec3::X,
            back: Vec3::Z,
            half: 9.5,
        },
        Stand {
            front: vec3(0.0, 0.0, -11.5),
            along: Vec3::NEG_X,
            back: Vec3::NEG_Z,
            half: 9.5,
        },
    ];
    let shirts = [
        vec3(0.16, 0.26, 0.62),
        vec3(0.62, 0.13, 0.16),
        vec3(0.86, 0.60, 0.18),
        vec3(0.80, 0.76, 0.68),
        vec3(0.10, 0.36, 0.38),
        vec3(0.30, 0.16, 0.34),
    ];
    for (s, stand) in stands.iter().enumerate() {
        let Stand {
            front,
            along,
            back,
            half,
        } = *stand;
        let board = |a: f32, y: f32| front + along * a + Vec3::Y * y;
        b.quad(
            [
                board(-half, 0.0),
                board(half, 0.0),
                board(half, 0.82),
                board(-half, 0.82),
            ],
            vec3(0.03, 0.16, 0.20),
            [0.0, 0.0, half / 5.0, 1.0],
            BOARD,
        );
        for row in 0..11 {
            let depth = 0.7 + row as f32 * 0.85;
            let height = 0.55 + row as f32 * 0.50;
            let a = front + back * depth - along * half;
            let z = front + back * (depth + 0.85) + along * half + Vec3::Y * height;
            b.slab(a.min(z).with_y(0.0), a.max(z), vec3(0.11, 0.085, 0.12));
            let seats = (half * 2.0 / 0.56) as usize;
            for seat in 0..seats {
                if rng.chance(0.10) {
                    continue;
                }
                let at = front
                    + back * (depth + 0.35)
                    + along * (-half + 0.3 + seat as f32 * 0.56 + rng.range(-0.07, 0.07))
                    + Vec3::Y * height;
                let (w, h) = (0.31, 0.98 + rng.range(-0.06, 0.1));
                let fade = 0.88 - row as f32 * 0.05;
                let color = if rng.chance(0.34) {
                    shirts[s % 2]
                } else {
                    rng.pick(&shirts)
                } * fade;
                let seed = (rng.unit() * 900.0).floor();
                b.quad(
                    [
                        at - along * w,
                        at + along * w,
                        at + along * w + Vec3::Y * h,
                        at - along * w + Vec3::Y * h,
                    ],
                    color,
                    [0.0, 1.0, 1.0, 0.0],
                    CROWD + seed,
                );
            }
        }
        let wall = front + back * 10.2;
        b.quad(
            [
                wall - along * (half + 12.0),
                wall + along * (half + 12.0),
                wall + along * (half + 12.0) + Vec3::Y * 13.0,
                wall - along * (half + 12.0) + Vec3::Y * 13.0,
            ],
            vec3(0.13, 0.075, 0.12),
            [0.0, 0.0, 1.0, 1.0],
            PLAIN,
        );
        for i in 0..3 {
            let at = wall - back * 0.05 + along * ((i as f32 - 1.0) * half * 0.66) + Vec3::Y * 7.1;
            let color = [
                vec3(0.56, 0.10, 0.13),
                vec3(0.72, 0.42, 0.08),
                vec3(0.09, 0.18, 0.46),
            ][(i + s) % 3];
            let u = ((i + s) % 4) as f32 * 0.25;
            b.quad(
                [
                    at - along * 2.4,
                    at + along * 2.4,
                    at + along * 2.4 + Vec3::Y * 1.15,
                    at - along * 2.4 + Vec3::Y * 1.15,
                ],
                color,
                [u, 0.0, u + 0.25, 1.0],
                BOARD,
            );
        }
    }
    b.quad(
        [
            vec3(-22.0, 11.0, -26.0),
            vec3(22.0, 11.0, -26.0),
            vec3(22.0, 11.0, 26.0),
            vec3(-22.0, 11.0, 26.0),
        ],
        vec3(0.045, 0.03, 0.055),
        [0.0, 0.0, 1.0, 1.0],
        PLAIN,
    );
    for i in -4_i16..=4 {
        let z = f32::from(i) * 5.0;
        b.slab(
            vec3(-20.0, 9.3, z - 0.10),
            vec3(20.0, 9.5, z + 0.10),
            vec3(0.09, 0.065, 0.09),
        );
    }
    Geometry::new(gl, &FIELDS, &bytes(&b.data), None)
}

pub fn lamps() -> impl Iterator<Item = Vec3> {
    (-4_i16..=4).flat_map(|z| {
        (-3_i16..=3).map(move |x| vec3(f32::from(x) * 4.0 + 2.0, 9.1, f32::from(z) * 5.0))
    })
}
