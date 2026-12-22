//! Metres and seconds. The midline is x = 0, team 0 defends x < 0, team 1 defends x > 0, z runs across the court.
pub const DT: f32 = 1.0 / 60.0;

pub mod court {
    pub const HALF_L: f32 = 6.5;
    pub const HALF_W: f32 = 4.0;
    pub const LOBBY: f32 = 1.0;
    pub const BAULK: f32 = 3.75;
    pub const BONUS: f32 = 4.75;
}

pub const SET_TIME: f32 = 2.3;
pub const INTRO_TIME: f32 = 4.2;
pub const RESULT_TIME: f32 = 3.1;
pub const BIG_RESULT_TIME: f32 = 4.8;
pub const HALF_TIME: f32 = 4.0;

pub const ACCEL: f32 = 26.0;
pub const BRAKE: f32 = 32.0;
pub const TURN: f32 = 13.0;
pub const RAID_FWD: f32 = 3.4;
pub const RAID_SIDE: f32 = 3.9;
pub const RAID_BACK: f32 = 3.2;
pub const RAID_RUN: f32 = 4.7;
pub const DEF_MOVE: f32 = 3.4;
pub const DEF_CHASE: f32 = 4.7;
pub const BOOST: f32 = 1.15;
pub const BOOST_TIME: f32 = 1.0;
pub const BODY: f32 = 0.31;

/// An outstretched hand or foot: winds up, is live, then recovers.
pub struct Reach {
    pub wind: f32,
    pub live: f32,
    pub end: f32,
    pub reach: f32,
    pub lunge: f32,
}
pub const TAG: Reach = Reach { wind: 0.1, live: 0.24, end: 0.42, reach: 1.24, lunge: 2.4 };
pub const KICK: Reach = Reach { wind: 0.17, live: 0.32, end: 0.64, reach: 1.68, lunge: 1.4 };

pub const DODGE_FREE: f32 = 0.36;
pub const DODGE_END: f32 = 0.5;
pub const DODGE_COOL: f32 = 0.8;
pub const DODGE_SPEED: f32 = 5.2;
pub const DODGE_PERFECT: f32 = 0.24;
pub const HOP_FREE: f32 = 0.3;
pub const HOP_END: f32 = 0.45;
pub const HOP_COOL: f32 = 1.1;
pub const HOP_SPEED: f32 = 4.4;

pub struct Tackle {
    pub wind: f32,
    pub live: f32,
    pub speed: f32,
    pub reach: f32,
    pub hold: f32,
    pub miss: f32,
}
const fn tackle(wind: f32, live: f32, speed: f32, reach: f32, hold: f32, miss: f32) -> Tackle {
    Tackle { wind, live, speed, reach, hold, miss }
}
pub const ANKLE: Tackle = tackle(0.2, 0.18, 4.2, 0.74, 0.5, 0.75);
pub const THIGH: Tackle = tackle(0.19, 0.2, 4.4, 0.72, 0.52, 0.65);
pub const WAIST: Tackle = tackle(0.15, 0.2, 4.6, 0.72, 0.6, 0.6);
pub const DIVE: Tackle = tackle(0.22, 0.34, 6.4, 0.78, 0.44, 1.1);
pub const PUSH: Tackle = tackle(0.16, 0.22, 5.0, 0.78, 0.0, 0.6);
pub const CHAIN: Tackle = tackle(0.0, 0.0, 0.0, 0.0, 0.6, 0.0);
pub const TACKLE_RANGE: f32 = 2.35;
pub const CLOSE_RANGE: f32 = 1.5;
pub const TACKLE_COOL: f32 = 0.5;

pub const TUG_START: f32 = 0.52;
pub const TUG_RAIDER: f32 = 0.3;
pub const TUG_MASH: f32 = 0.036;
pub const TUG_HOLD_MASH: f32 = 0.02;
pub const TUG_RATE: f32 = 0.95;
/// Ticks between two presses that count, so a macro cannot out-mash a quick thumb.
pub const MASH_GAP: u32 = 5;
pub const DRAG: f32 = 1.75;
pub const REACH_LINE: f32 = 0.78;
pub const HOLD_MAX: f32 = 6.0;
pub const CALL_TIME: f32 = 1.7;
pub const CALL_COOL: f32 = 5.0;

/// Depth from the midline and place across, by number on court. Corners stand forward and wide.
pub fn formation(n: usize, i: usize) -> (f32, f32) {
    const F: [&[(f32, f32)]; 7] = [
        &[(5.2, 0.0)],
        &[(5.2, -0.75), (5.2, 0.75)],
        &[(5.0, -1.9), (5.6, 0.0), (5.0, 1.9)],
        &[(4.9, -2.7), (5.5, -1.3), (5.5, 1.3), (4.9, 2.7)],
        &[(4.9, -3.1), (5.6, -1.9), (5.7, 0.0), (5.6, 1.9), (4.9, 3.1)],
        &[(5.0, -3.3), (5.7, -2.1), (5.5, -0.7), (5.5, 0.7), (5.7, 2.1), (5.0, 3.3)],
        &[(5.0, -3.35), (5.7, -2.25), (5.45, -1.1), (5.85, 0.0), (5.45, 1.1), (5.7, 2.25), (5.0, 3.35)],
    ];
    let row = F[n.clamp(1, 7) - 1];
    row[i.min(row.len() - 1)]
}
/// Neighbours who hold hands, by place in the formation.
pub fn links(n: usize) -> &'static [(u8, u8)] {
    match n {
        2 | 3 => &[(0, 1)],
        4 => &[(0, 1), (2, 3)],
        5 => &[(0, 1), (3, 4)],
        6 => &[(0, 1), (2, 3), (4, 5)],
        7 => &[(0, 1), (2, 3), (3, 4), (5, 6)],
        _ => &[],
    }
}

/// How well the robots of a team play.
pub struct Level {
    pub react: f32,
    pub dodge: f32,
    pub hop: f32,
    pub nerve: f32,
    pub tell: f32,
    pub mash: f32,
    pub commit: usize,
}
pub const LEVELS: [Level; 5] = [
    Level { react: 0.5, dodge: 0.0, hop: 0.0, nerve: 0.0, tell: 0.4, mash: 1.5, commit: 0 },
    Level { react: 0.34, dodge: 0.3, hop: 0.06, nerve: 0.62, tell: 0.3, mash: 3.0, commit: 1 },
    Level { react: 0.26, dodge: 0.48, hop: 0.12, nerve: 0.84, tell: 0.2, mash: 4.4, commit: 1 },
    Level { react: 0.2, dodge: 0.62, hop: 0.2, nerve: 1.0, tell: 0.12, mash: 5.6, commit: 2 },
    Level { react: 0.15, dodge: 0.75, hop: 0.28, nerve: 1.12, tell: 0.06, mash: 6.8, commit: 2 },
];
