//! Every number that shapes the feel. Metres, seconds, radians unless the name says ticks.
use crate::kinds::{Difficulty, TackleKind};

pub const TICK: f32 = 1.0 / 60.0;

pub struct Court {
    pub half_length: f32,
    pub half_width: f32,
    pub lobby: f32,
    pub baulk: f32,
    pub bonus: f32,
}

#[derive(Clone, Copy)]
pub struct Gait {
    pub forward: f32,
    pub side: f32,
    pub back: f32,
    pub accel: f32,
    pub brake: f32,
    pub turn: f32,
    /// How fast he closes on the pace he wants, per second. Lower and he rolls into it instead of twitching about it.
    pub ease: f32,
}

#[derive(Clone, Copy)]
pub struct Evade {
    pub span: f32,
    pub distance: f32,
    pub safe: f32,
}

pub struct Hold {
    pub range: f32,
    pub speed: f32,
    pub reach: f32,
    pub active: f32,
    pub whiff: f32,
    pub grip: f32,
    pub drag: f32,
    pub offset: f32,
    pub height: f32,
}

pub struct Level {
    /// How late they see what he does.
    pub reaction_ticks: u8,
    /// How long the body shows a tackle before it goes.
    pub windup: f32,
    /// How far they aim ahead of a moving man, 0 to 1.
    pub lead: f32,
    pub aim_error: f32,
    /// Chance that the bait man's cover falls for a first feint.
    pub bite: f32,
    /// Chance that a set man hops out of a touch thrown from full reach.
    pub slip: f32,
    /// Chance that a set man goes to meet a dash that comes at him.
    pub brace: f32,
    /// Chance that a mistake is punished at all.
    pub punish: f32,
    /// Chance that a second man goes with the first.
    pub together: f32,
    pub join_delay: f32,
    /// Men who run to shut the way home.
    pub guards: u8,
    pub run: f32,
    /// Rest between two plays.
    pub rest: f32,
    /// Seconds he may stand still, hug a line or stay deep before they act.
    pub still: f32,
    pub side: f32,
    pub deep: f32,
    /// Seconds he may hang about past the baulk line.
    pub loiter: f32,
    /// The same once three or fewer are left.
    pub wait: f32,
    /// Seconds he may walk straight at a man.
    pub rush: f32,
    pub perfect: f32,
    pub grip: f32,
}

pub struct Tune {
    pub court: Court,
    pub body: f32,
    pub foot: f32,
    pub edge_speed: f32,
    pub lean_push: f32,
    pub lean_time: f32,

    pub prowl: Gait,
    /// How much faster than that a person prowls, and how fast he comes in while nobody is near.
    pub quick: f32,
    pub stride: f32,
    /// Metres inside which the nearest man holds his chest.
    pub focus: f32,
    pub sprint: Gait,
    /// How long the stick must point home before he turns his back and runs.
    pub turn_home: f32,
    pub defend: Gait,
    pub buffer_ticks: u8,

    pub touch_range: f32,
    pub touch_startup: f32,
    pub touch_active: f32,
    pub touch_speed: f32,
    pub touch_recover: [f32; 2],
    pub hand_reach: f32,
    pub foot_reach: f32,
    pub kick_from: f32,
    /// At a run he reaches with the hand, however far.
    pub kick_pace: f32,
    /// A dash, with the seconds of safety a well timed dodge out of it gives, and seconds off balance after one nothing came of.
    pub burst: Evade,
    pub burst_open: f32,
    /// What is left of his pace while he is.
    pub burst_pace: f32,
    pub burst_stamina: f32,
    /// Breath it burns, how much farther a touch reaches out of it, and how much of a set man's chance to hop away is left.
    pub burst_breath: f32,
    pub burst_reach: f32,
    pub burst_slip: f32,
    pub brace_range: f32,
    pub brace_windup: [f32; 2],
    /// Last seconds of a dash in which a dodge comes out of it safe and free.
    pub burst_dodge: f32,
    pub wrong_foot: f32,
    /// Seconds awake, and worn out after it, and how much faster and slower he is in each.
    pub awake: f32,
    pub weary: f32,
    pub awake_pace: f32,
    pub weary_pace: f32,
    /// How fast breath goes while he is awake, how much wider the moment for a perfect dodge is, and how much of a tackle's miss chance is left.
    pub awake_breath: f32,
    pub awake_perfect: f32,
    pub awake_hold: f32,
    /// Grip a held man throws off by awakening.
    pub awake_wrench: f32,
    /// What a perfect dodge, a touch, one deep in their half, one out of a dash, the bonus, a broken hold, a hold and a touch slipped add to it.
    pub fire: [f32; 8],

    pub feint_span: f32,
    pub feint_hit: f32,
    pub feint_sight: f32,
    /// Raid seconds in which their nerve wears thin, and what is left of a feint before that.
    pub nerve: [f32; 3],
    pub feint_fade: f32,
    pub feint_tired: f32,
    pub lure_time: f32,
    pub lure_speed: f32,
    /// How near his lunge brings the man who falls for it.
    pub lure_gap: f32,
    /// How much warier each touch makes the rest, and a man who is walked straight at.
    pub wiser: [f32; 2],

    /// How well a set man still slips a touch, and holds his nerve, when only three are left.
    pub thin: f32,

    pub cut: Evade,
    pub hop: Evade,
    pub hop_height: f32,
    pub dubki: Evade,
    pub dodge_stamina: f32,
    /// What one costs with nobody coming. One in the last moment is free, so timing strings them together and hammering runs dry.
    pub dodge_idle: f32,
    pub stamina_regen: f32,
    pub slow_ticks: u16,
    pub slow_flow: f32,
    pub slow_pace: f32,
    pub stop_flow: f32,
    pub stop_touch: u8,
    pub stop_grab: u8,
    pub finish_ticks: u16,
    pub finish_flow: f32,

    /// Seconds on his feet beyond the bonus line before it counts.
    pub bonus_hold: f32,
    pub breath: f32,

    pub tackle: [Hold; 5],
    pub clasp_ticks: u8,
    pub walk_in_speed: f32,
    pub walk_in_ticks: u8,
    pub human_windup: f32,
    pub human_steer: f32,
    /// Grip a person adds with each pull while he holds on, and the least time between two that count.
    pub haul: f32,
    pub haul_beat: f32,
    /// Extra grip at the start for a hold taken at a good moment.
    pub sure_grip: f32,
    pub hop_safe: f32,
    pub hop_stamina: f32,
    /// What each thing the raider gives away adds to the odds of a hold: his back, depth, standing still, short breath, the side line, tired legs,
    /// each team mate close to him, a chain, and nothing at all.
    pub odds: [f32; 9],
    /// How much of that a raider of each skill can still get away with, how much finishes him, and the best odds there are.
    pub odds_span: [[f32; 2]; 4],
    pub odds_top: f32,
    /// What is left of the odds while he has only just come in, and the raid seconds over which that wears off.
    pub fresh: [f32; 3],
    /// Seconds longer a person lies stretched out after a hopeless tackle.
    pub rash: f32,
    /// Odds at which his partner, and then a third man, goes with a person.
    pub join_odds: [f32; 2],
    /// How much of the first move the robots leave to a person who defends with them, 1 for none of it.
    pub follow: f32,
    pub led_delay: f32,
    pub sprawl_time: f32,
    pub rise_time: f32,
    pub shove_room: f32,
    pub shove: f32,
    pub grip_start: f32,
    pub grip_join: f32,
    pub grip_rate: [f32; 4],
    pub heave: f32,
    pub heave_beat: f32,
    pub heave_width: f32,
    pub lunge: f32,
    pub drag_speed: [f32; 4],
    /// How much of his own speed a tackler gives the raider, and how fast one to four holders drive him back up the court.
    pub impact: f32,
    pub drive: [f32; 4],
    pub reach_line: f32,
    pub max_holders: u8,
    pub super_grip: f32,

    pub intro: f32,
    pub result: f32,
    pub result_earned: f32,
    pub result_skip: f32,
    pub half_time: f32,
    /// Raids at most after full time when the scores stay level.
    pub extra: u8,
    pub raids: u8,
    pub super_tackle: u8,

    /// Clear mat they keep between themselves and his reach.
    pub keep: f32,
    pub bait_keep: f32,
    pub anchor_speed: f32,
    pub link_reach: f32,
    pub sight: f32,
    pub gate_depth: f32,
    pub gate_gap: f32,

    pub levels: [Level; 3],
    /// How easily the man in each slot bites, 1 for most.
    pub hot: [f32; 7],
}

#[cfg(not(feature = "lab"))]
pub const T: Tune = GAME;
#[cfg(feature = "lab")]
pub use crate::lab::T;

#[cfg(not(feature = "lab"))]
static SHARED: Tune = GAME;
#[cfg(feature = "lab")]
use crate::lab::T as SHARED;

/// For callers that keep a reference.
pub fn shared() -> &'static Tune {
    &SHARED
}

pub const GAME: Tune = Tune {
    court: Court { half_length: 8.0, half_width: 6.2, lobby: 1.2, baulk: 4.6, bonus: 5.85 },
    body: 0.32,
    foot: 0.25,
    edge_speed: 0.5,
    lean_push: 0.8,
    lean_time: 0.75,

    prowl: Gait { forward: 2.7, side: 2.5, back: 2.6, accel: 22.0, brake: 30.0, turn: 9.0, ease: 60.0 },
    quick: 1.08,
    stride: 3.5,
    focus: 3.2,
    sprint: Gait { forward: 6.2, side: 5.4, back: 3.6, accel: 19.0, brake: 26.0, turn: 11.0, ease: 20.0 },
    turn_home: 0.13,
    defend: Gait { forward: 5.0, side: 3.7, back: 3.1, accel: 15.0, brake: 22.0, turn: 8.0, ease: 8.0 },
    buffer_ticks: 8,

    touch_range: 1.75,
    touch_startup: 0.07,
    touch_active: 0.14,
    touch_speed: 7.0,
    touch_recover: [0.2, 0.5],
    hand_reach: 0.95,
    foot_reach: 1.15,
    kick_from: 1.42,
    kick_pace: 3.4,
    burst: Evade { span: 0.28, distance: 2.7, safe: 0.3 },
    burst_open: 0.45,
    burst_pace: 0.6,
    burst_stamina: 0.26,
    burst_breath: 1.5,
    burst_reach: 0.45,
    burst_slip: 0.8,
    brace_range: 3.8,
    brace_windup: [0.06, 0.24],
    burst_dodge: 0.17,
    wrong_foot: 3.2,
    awake: 5.0,
    weary: 3.0,
    awake_pace: 1.16,
    weary_pace: 0.8,
    awake_breath: 2.0,
    awake_perfect: 1.5,
    awake_hold: 0.6,
    awake_wrench: 0.35,
    fire: [0.3, 0.12, 0.1, 0.16, 0.15, 0.3, 0.3, 0.2],
    feint_span: 0.34,
    feint_hit: 0.12,
    feint_sight: 3.6,
    nerve: [8.0, 15.5, 0.08],
    feint_fade: 0.3,
    feint_tired: 0.8,
    lure_time: 1.0,
    lure_speed: 5.5,
    lure_gap: 1.35,
    wiser: [0.5, 3.5],

    thin: 0.75,

    cut: Evade { span: 0.36, distance: 1.75, safe: 0.3 },
    hop: Evade { span: 0.5, distance: 1.9, safe: 0.12 },
    hop_height: 0.62,
    dubki: Evade { span: 0.52, distance: 2.3, safe: 0.12 },
    dodge_stamina: 0.3,
    dodge_idle: 0.5,
    stamina_regen: 0.14,
    slow_ticks: 26,
    slow_flow: 0.38,
    slow_pace: 0.62,
    stop_flow: 0.05,
    stop_touch: 3,
    stop_grab: 3,
    finish_ticks: 40,
    finish_flow: 0.4,

    bonus_hold: 0.4,
    breath: 30.0,

    tackle: [
        Hold { range: 1.85, speed: 6.6, reach: 0.8, active: 0.26, whiff: 0.85, grip: 0.9, drag: 0.7, offset: 0.62, height: 0.25 },
        Hold { range: 1.7, speed: 6.4, reach: 0.85, active: 0.24, whiff: 0.75, grip: 1.05, drag: 0.8, offset: 0.55, height: 0.6 },
        Hold { range: 1.6, speed: 6.0, reach: 0.88, active: 0.24, whiff: 0.7, grip: 1.1, drag: 0.85, offset: 0.48, height: 1.0 },
        Hold { range: 1.6, speed: 5.2, reach: 0.95, active: 0.28, whiff: 0.7, grip: 1.0, drag: 0.7, offset: 0.52, height: 1.15 },
        Hold { range: 2.3, speed: 7.6, reach: 0.85, active: 0.32, whiff: 0.9, grip: 0.9, drag: 0.9, offset: 0.5, height: 1.05 },
    ],
    clasp_ticks: 4,
    walk_in_speed: 3.1,
    walk_in_ticks: 9,
    human_windup: 0.2,
    human_steer: 4.0,
    haul: 0.06,
    haul_beat: 0.13,
    sure_grip: 0.2,
    hop_safe: 0.24,
    hop_stamina: 0.3,
    odds: [0.62, 0.32, 0.3, 0.35, 0.35, 0.2, 0.06, 0.08, 0.04],
    odds_span: [[0.0, 0.6], [0.18, 0.86], [0.27, 0.95], [0.32, 1.0]],
    odds_top: 0.94,
    fresh: [0.45, 2.5, 7.0],
    rash: 0.6,
    join_odds: [0.4, 0.65],
    follow: 0.35,
    led_delay: 0.9,
    sprawl_time: 0.8,
    rise_time: 0.5,
    shove_room: 1.0,
    shove: 6.8,
    grip_start: 0.28,
    grip_join: 0.12,
    grip_rate: [0.27, 0.55, 0.85, 1.1],
    heave: 0.14,
    heave_beat: 0.28,
    heave_width: 0.16,
    lunge: 2.1,
    drag_speed: [1.15, 0.7, 0.4, 0.2],
    impact: 0.42,
    drive: [0.25, 0.5, 0.75, 0.9],
    reach_line: 0.7,
    max_holders: 4,
    super_grip: 1.05,

    intro: 1.0,
    result: 2.8,
    result_earned: 3.8,
    result_skip: 1.2,
    half_time: 20.0,
    extra: 6,
    raids: 30,
    super_tackle: 3,

    keep: 2.15,
    bait_keep: 1.85,
    anchor_speed: 2.3,
    link_reach: 1.75,
    sight: 1.25,
    gate_depth: 2.5,
    gate_gap: 1.7,

    levels: [
        Level {
            reaction_ticks: 17,
            windup: 0.7,
            lead: 0.55,
            aim_error: 0.12,
            bite: 1.6,
            slip: 0.9,
            brace: 0.6,
            punish: 0.9,
            together: 0.45,
            join_delay: 0.9,
            guards: 2,
            run: 4.8,
            rest: 1.9,
            still: 2.6,
            side: 1.3,
            deep: 0.6,
            loiter: 4.4,
            wait: 6.6,
            rush: 0.42,
            perfect: 0.2,
            grip: 0.86,
        },
        Level {
            reaction_ticks: 13,
            windup: 0.58,
            lead: 0.8,
            aim_error: 0.08,
            bite: 1.0,
            slip: 0.9,
            brace: 0.72,
            punish: 0.9,
            together: 0.55,
            join_delay: 0.75,
            guards: 3,
            run: 4.8,
            rest: 1.2,
            still: 2.4,
            side: 1.1,
            deep: 0.34,
            loiter: 4.2,
            wait: 6.1,
            rush: 0.5,
            perfect: 0.16,
            grip: 1.0,
        },
        Level {
            reaction_ticks: 11,
            windup: 0.53,
            lead: 0.9,
            aim_error: 0.05,
            bite: 0.82,
            slip: 0.84,
            brace: 0.82,
            punish: 0.9,
            together: 0.52,
            join_delay: 0.62,
            guards: 3,
            run: 4.9,
            rest: 1.0,
            still: 1.8,
            side: 1.07,
            deep: 0.26,
            loiter: 4.7,
            wait: 6.3,
            rush: 0.45,
            perfect: 0.12,
            grip: 1.05,
        },
    ],
    hot: [0.9, 1.0, 1.1, 0.7, 1.35, 1.0, 0.8],
};

impl Tune {
    pub fn level(&self, d: Difficulty) -> &Level {
        &self.levels[d as usize]
    }
    pub fn hold(&self, k: TackleKind) -> &Hold {
        &self.tackle[k as usize]
    }
}
