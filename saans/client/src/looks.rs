use crate::athlete::sculpt::{Build, HairStyle};
use glam::{Vec3, vec3};
use saans_rules::{SQUAD, Side};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Beard {
    Clean,
    Moustache,
    Stubble,
    Full,
}

#[derive(Clone, Copy, Debug)]
pub struct Look {
    pub build: Frame,
    pub skin: u32,
    pub hair: u32,
    pub iris: u32,
    pub style: HairStyle,
    pub beard: Beard,
    pub brow: f32,
    pub eye: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Frame {
    Lean,
    Solid,
    Heavy,
}

impl Frame {
    pub const ALL: [Frame; 3] = [Frame::Lean, Frame::Solid, Frame::Heavy];

    pub fn build(self) -> Build {
        match self {
            Frame::Lean => Build {
                muscle: 0.96,
                girth: 0.93,
            },
            Frame::Solid => Build {
                muscle: 1.05,
                girth: 1.0,
            },
            Frame::Heavy => Build {
                muscle: 1.16,
                girth: 1.12,
            },
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Kit {
    pub main: u32,
    pub trim: u32,
    pub shorts: u32,
    pub shoe: u32,
    pub glow: u32,
}

pub const KITS: [Kit; 2] = [
    Kit {
        main: 0x233f9c,
        trim: 0xf4eedc,
        shorts: 0x18285e,
        shoe: 0xf0f0ee,
        glow: 0x4cc9ff,
    },
    Kit {
        main: 0xf1e7d3,
        trim: 0xb01e2a,
        shorts: 0x8c1722,
        shoe: 0x221c22,
        glow: 0xff5a36,
    },
];

pub fn rgb(hex: u32) -> Vec3 {
    let part = |shift: u32| ((hex >> shift) & 0xff) as f32 / 255.0;
    vec3(part(16), part(8), part(0))
}

const fn style(
    seed: u32,
    length: f32,
    lift: f32,
    sweep: f32,
    fringe: f32,
    tail: bool,
) -> HairStyle {
    HairStyle {
        seed,
        length,
        lift,
        sweep,
        fringe,
        tail,
    }
}

const fn look(
    build: Frame,
    [skin, hair, iris]: [u32; 3],
    style: HairStyle,
    beard: Beard,
    [brow, eye]: [f32; 2],
) -> Look {
    Look {
        build,
        skin,
        hair,
        iris,
        style,
        beard,
        brow,
        eye,
    }
}

const LOOKS: [[Look; SQUAD]; 2] = [
    [
        look(
            Frame::Solid,
            [0xe3b086, 0x1d1a26, 0x5b3a1e],
            style(11, 0.050, 0.75, 0.0, 0.7, false),
            Beard::Clean,
            [1.0, 0.8],
        ),
        look(
            Frame::Lean,
            [0xc98a5c, 0x3a2018, 0x8a5a1e],
            style(12, 0.110, 0.35, 0.30, 1.0, false),
            Beard::Stubble,
            [0.9, 1.0],
        ),
        look(
            Frame::Lean,
            [0xb9784c, 0x171628, 0x2f8fc9],
            style(13, 0.125, 0.66, 0.14, 1.15, false),
            Beard::Clean,
            [1.0, 1.1],
        ),
        look(
            Frame::Heavy,
            [0x965c3a, 0x141216, 0x4a2a16],
            style(14, 0.036, 0.80, 0.0, 0.5, false),
            Beard::Full,
            [1.4, 0.8],
        ),
        look(
            Frame::Lean,
            [0xd89d70, 0x7a3b1c, 0x3f7a4a],
            style(15, 0.105, 0.52, -0.28, 1.2, false),
            Beard::Clean,
            [0.8, 1.15],
        ),
        look(
            Frame::Solid,
            [0x834e33, 0x121014, 0x6a3a18],
            style(16, 0.082, 0.45, 0.0, 0.7, true),
            Beard::Stubble,
            [1.1, 0.95],
        ),
        look(
            Frame::Heavy,
            [0xcf9266, 0x261a16, 0x55331a],
            style(17, 0.060, 0.60, 0.2, 0.6, false),
            Beard::Moustache,
            [1.3, 0.85],
        ),
    ],
    [
        look(
            Frame::Solid,
            [0xa86a45, 0x181414, 0x4a2a18],
            style(21, 0.050, 0.55, 0.0, 0.6, false),
            Beard::Moustache,
            [1.2, 0.85],
        ),
        look(
            Frame::Lean,
            [0xdca67c, 0x2a1c1a, 0x7a4a20],
            style(22, 0.115, 0.30, -0.32, 1.1, false),
            Beard::Clean,
            [0.9, 1.05],
        ),
        look(
            Frame::Solid,
            [0xc48256, 0x8a161e, 0xd97a12],
            style(23, 0.120, 0.86, 0.0, 0.8, false),
            Beard::Clean,
            [1.25, 1.0],
        ),
        look(
            Frame::Heavy,
            [0x7a472e, 0x100e12, 0x3a2012],
            style(24, 0.030, 0.80, 0.0, 0.5, false),
            Beard::Full,
            [1.5, 0.8],
        ),
        look(
            Frame::Lean,
            [0xe0ac80, 0x4a2a1a, 0x4a6a8a],
            style(25, 0.100, 0.55, 0.22, 1.25, false),
            Beard::Clean,
            [0.8, 1.2],
        ),
        look(
            Frame::Lean,
            [0x905738, 0x151218, 0x5a3418],
            style(26, 0.088, 0.70, -0.1, 0.9, true),
            Beard::Stubble,
            [1.0, 0.95],
        ),
        look(
            Frame::Heavy,
            [0xbd7d52, 0x1c1618, 0x4a2c16],
            style(27, 0.056, 0.45, -0.2, 0.7, false),
            Beard::Stubble,
            [1.35, 0.85],
        ),
    ],
];

pub fn look_of(side: Side, player: usize) -> &'static Look {
    &LOOKS[side.index()][player]
}
