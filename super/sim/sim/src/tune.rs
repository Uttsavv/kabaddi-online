//! Every number that shapes the feel. Metres, seconds, radians unless the name says ticks.
use crate::kinds::{Difficulty, TackleKind, Temper};

pub const TICK: f32 = 1.0 / 60.0;

pub struct Court {
    pub half_length: f32,
    pub half_width: f32,
    pub lobby: f32,
    pub baulk: f32,
    pub bonus: f32,
}

pub struct Gait {
    pub forward: f32,
    pub side: f32,
    pub back: f32,
    /// Off the mark, and close to full speed.
    pub accel: f32,
    pub accel_top: f32,
    pub brake: f32,
    pub cut: f32,
    pub turn_still: f32,
    pub turn_run: f32,
}

pub struct Evade {
    pub span: f32,
    pub distance: f32,
    pub safe: f32,
    pub height: f32,
}

pub struct Hold {
    pub range: f32,
    pub speed: f32,
    pub reach: f32,
    pub active: f32,
    pub whiff: f32,
    pub windup: f32,
    pub grip: f32,
    pub drag: f32,
    pub offset: f32,
    pub height: f32,
    /// Seconds from this grip closing until the man in it goes down.
    pub fall: f32,
}

pub struct Level {
    pub reaction_ticks: u8,
    pub windup: f32,
    pub coordination: f32,
    pub gap: [f32; 2],
    pub aim_error: f32,
    pub lead: f32,
    pub feint: f32,
    pub evade: f32,
    pub join_delay: f32,
    pub heat: f32,
    pub nerve: f32,
    /// Seconds he may loiter in their half before somebody must do something about it.
    pub lull: f32,
    /// Men who drop to shut the way home once a touch is owed.
    pub guards: u8,
    /// How far those men slide into his path, 0 to 1.
    pub cutoff: f32,
    pub phantom_window: f32,
    /// How long a robot raider's arm is out before he touches a man a person is steering.
    pub tell: f32,
    /// Chance that a set man slips a touch thrown from full reach.
    pub slip: f32,
    /// Chance that somebody near jumps on a touch that finds nobody.
    pub pounce: f32,
    /// Nerve he needs to close his arms on a raider who runs straight into him.
    pub brace: f32,
    /// Chance that a man in reach takes the first feint for a touch.
    pub bite: f32,
    /// Seconds between the end of one man's warning and the start of the next man's.
    pub beat: f32,
    /// Seconds a second man leaves between the first one's lunge and his own once somebody is touched.
    pub second: f32,
}

pub struct Person {
    pub aggression: f32,
    pub nerve: f32,
    pub patience: f32,
    pub creep: f32,
    pub feint: f32,
    pub solo: f32,
    pub radius: f32,
    pub favourite: Option<TackleKind>,
    pub favour: f32,
}

pub struct Tune {
    pub court: Court,
    pub body: f32,
    /// Extra room between two defenders while one of them reaches for the raider.
    pub lean: f32,
    /// More room again for a man who throws his arms about.
    pub cheer: f32,
    /// And the room two men on their feet leave for their elbows.
    pub elbows: f32,
    /// The same between the raider and a man either of whom leans in at the other.
    pub lean_in: f32,
    pub brush_speed: f32,
    /// Balance, from 0 to 1. Changing speed or way costs so much of it per metre a second, more when it goes against the way he is moving; the rest comes back in this many seconds.
    pub poise_cost: f32,
    pub poise_against: f32,
    pub poise_back: f32,
    /// Running flat out leaves him this much.
    pub poise_run: f32,
    /// Balance left as he lands from a hop, and what he needs to be set: a touch at a set man finds nobody.
    pub poise_hop: f32,
    pub set: f32,
    /// Wind a set man needs to get out of the way of a touch.
    pub slip_wind: f32,
    pub edge: f32,
    pub edge_speed: f32,
    /// How far inside the side line a robot defender keeps his middle, so that his feet stay in too.
    pub footing: f32,
    pub lean_push: f32,
    pub lean_time: f32,
    /// How deep a raider may go and still turn back for nothing. Beyond it he owes a touch or the baulk line.
    pub commit: f32,
    /// Metres a second a robot raider counts on when he works out whether he can still reach that line.
    pub owed_pace: f32,
    pub lean_grace: f32,
    pub trap_room: f32,
    pub trap_time: f32,
    /// How near a line he must be caught for a block to carry him over it.
    pub shove_room: f32,
    pub trap_shove: f32,

    pub raider: Gait,
    pub defender: Gait,
    /// The same for a defender a person moves, whose stick has to answer at once.
    pub led: Gait,
    /// How fast a lunge, a dive or a dodge gathers speed, how a reach slows into the touch, and how a missed dive slides out.
    pub launch: f32,
    pub land: f32,
    pub dive_slide: f32,
    pub focus_range: f32,
    pub buffer_ticks: u8,

    pub tap_startup_ticks: u8,
    pub hold_ticks: u8,
    pub tap_range: f32,
    pub tap_active: f32,
    pub tap_lunge: f32,
    pub tap_speed: f32,
    pub tap_recover_hit: f32,
    pub tap_recover_miss: f32,
    /// Seconds after a reach at which he may act again once it landed, run on, and dodge out of a miss.
    pub tap_free: [f32; 3],
    pub hand_reach: f32,
    /// Within how many metres a hand that is out finds even a man who hops away or was not meant.
    pub brush_reach: f32,
    /// How hard he slows as he comes to arm's length with his hand already on its way, in metres a second for each metre left.
    pub arm_brake: f32,
    pub foot_reach: f32,
    /// Past this gap he stretches a toe instead of a hand.
    pub toe_from: f32,
    /// How much better another man must be before the mark moves to him.
    pub mark_keep: f32,
    /// What a full cone off his stick costs a man against a full reach of distance, when a person steers.
    pub mark_steer: f32,
    /// How soon the mark follows the stick, so a shaking thumb does not throw it about.
    pub steer_ease: f32,
    pub tap_power: f32,
    pub tap_stamina: f32,
    pub tap_tired: f32,
    /// Share of a windup after which the tackle beats a plain touch.
    pub set_late: f32,

    pub press_speed: f32,
    /// How much of his pace a raider uses before his first touch, and how much less the defence attacks him until then.
    pub wary: f32,
    pub hold_back: f32,
    /// Nearer the midline than this an untested raider is let go.
    pub backed_out: f32,
    pub untested: f32,
    /// Seconds to put the whole arm out, how far into that it reads as a touch, and who is near enough to fall for it.
    pub feint_time: f32,
    pub feint_sell: f32,
    pub feint_range: f32,
    pub feint_speed: f32,
    /// Share of its pull each feint keeps after the one before.
    pub feint_stale: f32,
    pub bite_windup: f32,
    pub bite_whiff: f32,
    pub own_whiff: f32,
    pub shrug: f32,
    pub combo_window: f32,

    pub step: Evade,
    pub spin: Evade,
    pub leap: Evade,
    /// From how far through a leap a press is kept, and how long his feet are down before he dodges again.
    pub leap_heed: f32,
    pub leap_land: f32,
    pub evade_stamina: f32,
    /// How long after a dodge from nobody the next one buys him nothing.
    pub evade_stale: f32,
    pub stamina_regen: f32,
    /// Share of the usual warning left when the arm was already out as a fake.
    pub tell_after_fake: f32,
    /// What a person's grab costs him, and how much of its pace it keeps when he has nothing left.
    pub grab_stamina: f32,
    pub spent: f32,
    /// A person's dodge in defence: the wind it needs, how long it lets a hand go past, and how the world hangs when one does.
    pub slip_fresh: f32,
    pub slip_safe: f32,
    pub slip_ticks: u16,
    pub slip_flow: f32,

    pub phantom_ticks: u16,
    /// The same before he has touched anybody: the long ones are for the way home.
    pub phantom_early: u16,
    pub phantom_flow: f32,
    pub phantom_raider: f32,
    /// Clean dodges that put a person in the Zone.
    pub zone_reads: u8,
    pub zone_ticks: u16,
    pub zone_flow: f32,
    pub zone_raider: f32,
    pub zone_burn: f32,
    /// How long the hall goes dark and silent as the Zone opens, once a raid.
    pub opening_ticks: u8,
    /// A lunge at a feint that finds nobody: the picture stops, then the world crawls while he goes past.
    pub broke_ticks: u8,
    pub broke_still: u8,
    pub broke_flow: f32,
    pub phantom_safe: f32,

    pub stop_tap: u8,
    pub stop_counter: u8,
    pub stop_grab: u8,
    pub stop_burst: u8,
    pub stop_phantom: u8,
    pub stop_flow: f32,
    /// How long the first touch and the first grip of a raid hang after they land.
    pub hang_ticks: u16,
    pub hang_flow: f32,
    /// The first reach of a raid goes out in near silence.
    pub hush_ticks: u16,
    pub hush_flow: f32,
    /// How fast a person's own man still moves while the world hangs.
    pub lead_pace: f32,
    pub doubt_line: f32,
    pub doubt_ticks: u16,
    pub doubt_flow: f32,
    pub finish_ticks: u16,
    pub finish_flow: f32,
    pub awake_flow: f32,
    pub stand_ticks: u16,
    pub stand_flow: f32,

    pub breath: f32,
    /// The count starts as he crosses, or after this long if he will not.
    pub count_from: f32,
    pub feint_burn: f32,
    pub held_burn: f32,
    /// The last of his breath, in seconds, and of his room to a line he is driven over, in metres, over which a held raider's chances run out.
    pub last_gasp: f32,
    pub last_step: f32,
    pub awake_burn: f32,
    pub stand_burn: f32,
    pub rally_burn: f32,

    pub meter_tag: f32,
    pub meter_phantom: f32,
    pub meter_near: f32,
    pub meter_break: f32,
    pub meter_grab: f32,
    pub meter_catch: f32,
    pub meter_slip: f32,
    pub awake_time: f32,
    pub awake_speed: f32,
    pub awake_range: f32,
    pub awake_strength: f32,
    pub awake_blast: f32,
    pub rally_time: f32,

    pub tackle: [Hold; 5],
    pub grab_min_facing: f32,
    /// Ticks between a hand landing and the grip closing, where a late thumb still slips it.
    pub clasp_ticks: u8,
    /// The same grace when he ran into a waiting man, who gave no other warning.
    pub walk_in_ticks: u8,
    pub sprint_depth: f32,
    pub sprint_speed: f32,
    pub quick_windup: f32,
    pub coil_from: f32,
    pub coil_time: f32,
    pub coil_limit: f32,
    /// What a snatch gives away, and a full coil adds, when the grip closes.
    pub coil_grip: [f32; 2],
    pub coil_speed: f32,
    pub coil_dive: [f32; 2],
    pub dive_steer: f32,
    pub dive_cone: f32,
    pub grip_start: f32,
    pub grip_least: f32,
    /// Added when he is caught reaching, turning or landing.
    pub grip_open: f32,
    pub grip_join: f32,
    /// How close the rest may come to a floored raider while there is room on him, and once there is none.
    pub pile_reach: f32,
    pub pile_ring: f32,
    /// How near the raider a dive that ends against his holders still gets a hand on him, and the most speed it keeps if not.
    pub pile_join: f32,
    pub pile_drop: f32,
    /// Where the rest crowd round a held raider, how far apart, and how far round towards his way home they go in front of a person, and how far he moves before they follow.
    pub crowd: f32,
    pub crowd_gap: f32,
    pub crowd_arc: f32,
    pub crowd_shift: f32,
    /// Seconds before they all see it, and how they run in and pull up.
    pub crowd_react: f32,
    pub crowd_ease: f32,
    pub crowd_turn: f32,
    pub pile_back: f32,
    /// How far a lying man reaches past his hips to head and feet, and how close to him anyone may stand.
    pub lying: [f32; 2],
    pub beside: f32,
    pub pile_lane: f32,
    pub pile_windup: f32,
    /// How wide a helper runs round a floored man, and how far towards his head counts as in front.
    pub round: f32,
    pub round_from: f32,
    pub round_cost: f32,
    /// Seconds before the nearest man goes in on a fresh hold.
    pub first_join: f32,
    /// How much nearer a man must be to go in for one already running.
    pub take_place: f32,
    /// What a man costs who would have to come over one who already holds, in metres, and from which cosine between the two.
    pub over_mate: [f32; 2],
    /// How long, in seconds, he will look for a free side before he goes in anyway.
    pub go_round: f32,
    pub rally: f32,
    /// How much closer, in metres, the others stand while a person is up against the raider, and over which distances that sets in.
    pub net: f32,
    pub net_from: [f32; 2],
    /// The others leave their set-up and come up beside a person once he is this close to the raider: fully, and not at all.
    pub back_up: [f32; 2],
    /// Further than this from a raider a team-mate has caught, a person goes over to the man with the grip.
    pub reach_hold: f32,
    /// How a person's own tackle carries the raider away from the midline, and how much sooner it puts him down.
    pub own_drive: f32,
    pub own_fall: f32,
    pub grip_rate: f32,
    pub grip_ramp: f32,
    pub pull: f32,
    pub heave: f32,
    /// Seconds between the moments the grip gives, and how far either side of one still counts.
    pub heave_lead: f32,
    pub heave_period: f32,
    pub heave_width: f32,
    pub heave_kick: f32,
    /// Seconds between presses before one has his full weight behind it.
    pub tug_rest: f32,
    pub clinch: f32,
    /// Share of its strength a person's grip keeps between squeezes, and what each man already helping loses of his own beside it.
    pub own_grip: f32,
    pub own_help: f32,
    /// A person's hold is settled soon after this many seconds: whoever is ahead then pulls further ahead, this fast.
    pub settle_from: f32,
    pub settle_rate: f32,
    pub drag_speed: f32,
    pub drag_share: f32,
    pub drag_keep: f32,
    pub haul: f32,
    pub reach_line: f32,
    /// How much further the line is within his hand once he is stretched out on the mat.
    pub stretch: f32,
    /// More again once a second man has flattened him.
    pub stretch_flat: f32,
    pub flat_time: f32,
    /// How hard each man who joins drags him back from the line.
    pub join_haul: f32,
    /// A caught man is dragged back until his hand is clear of the line, and this fast.
    pub pin_clear: f32,
    pub pin_haul: f32,
    pub fall_time: f32,
    /// How far to the far side of the raider a falling holder ends up, as a cosine, and how fast he goes round, in m/s.
    pub fall_clear: f32,
    pub fall_round: f32,
    /// How far apart two men who hold him keep.
    pub abreast: f32,
    /// How fast a man who has hold of the raider closes the last of the gap, in metres a second.
    pub hold_pull: f32,
    pub fall_join: f32,
    /// How far down he is when his hands and knees meet the mat.
    pub fall_lands: f32,
    pub dive_lands: f32,
    pub fall_stall: f32,
    pub get_up: f32,
    pub crawl: f32,
    pub carry: f32,
    pub carry_time: f32,
    pub burst_stamina: f32,
    pub burst_radius: f32,
    pub max_holders: u8,
    /// How many more drop on him once he is down, how far down that is, how long apart, from how near, and how far out they lie.
    pub heap: u8,
    pub heap_low: f32,
    pub heap_weight: f32,
    pub heap_gap: f32,
    pub half_length: f32,
    pub pile_clear: f32,
    pub held_clear: f32,
    pub holder_clear: f32,
    pub crowd_long: f32,
    pub heap_reach: f32,
    pub heap_offset: f32,
    pub heap_abreast: f32,
    /// They only spend themselves on a hold that is at least this firm.
    pub heap_grip: f32,
    /// How far round towards his head they may come from, as a cosine.
    pub heap_side: f32,

    pub last_stand: u8,
    pub stand_speed: f32,
    pub stand_windup: f32,
    pub stand_grip: f32,
    pub stand_range: f32,

    pub down_time: f32,
    pub rise_time: f32,
    /// Up off the mat once he is loose.
    pub break_time: f32,
    /// Seconds from there until he is at full pace again, and the share of it he starts from.
    pub climb: [f32; 2],
    pub stagger_time: f32,
    /// How soon the first and the second man thrown off dive after a raider who broke out, and the furthest they go for him.
    pub chase_after: [f32; 2],
    pub chase_from: f32,
    pub chase_windup: f32,
    /// How near his dive has to bring a robot to the raider, or he keeps his feet: in play, and when he was just thrown off.
    pub dives_within: [f32; 2],
    /// How long a raider who reached the line from under a pile lies there before he gets up.
    pub spent_time: f32,
    /// Share of a shrug that moves a man who lies at the raider's ankles.
    pub shrug_low: f32,
    /// How fast those who stand round him are knocked back when he breaks free, in metres a second, and within how many metres.
    pub jolt: [f32; 2],
    /// How many times harder that is for the two most in his way.
    pub blast: f32,
    pub intro: f32,
    pub result: f32,
    pub result_empty: f32,
    pub result_super: f32,
    pub result_caught: f32,
    /// Seconds into a result from which a press moves the match on.
    pub wave_on: f32,
    /// Seconds after a catch at which the man who made it lets go and gets up.
    pub tackler_up: f32,
    /// Seconds between one man getting off the raider and the next.
    pub peel: f32,
    /// How long the beaten raider lies there at least.
    pub beaten: f32,
    /// Metres within which two men on the raider crowd each other.
    pub crowded: f32,
    /// How fast a defender dragged over the midline returns to his half, in m/s.
    pub back_over: f32,
    /// Metres over the midline beyond which he counts as dragged there and not jostled.
    pub stray: f32,
    /// The room, in metres, a raider who got home is given by his own men, and how far ahead of him they see it coming, in seconds.
    pub welcome: f32,
    /// How fast his own men clear the way for him, in m/s.
    pub step_aside: f32,
    pub welcome_lead: f32,
    /// How far into his own half a raider who got home runs before he celebrates, and the longest he takes over it.
    pub run_on: f32,
    pub run_on_time: f32,
    /// How hard he brakes once he is home, in m/s², and the longest he takes over it, in seconds.
    pub ease_up: f32,
    pub ease_time: f32,
    /// How far apart he and the team-mate who greets him stand, and the furthest that man comes from.
    pub greet: f32,
    pub greet_from: f32,
    pub raids: u8,

    pub near_radius: f32,
    pub far_radius: f32,
    /// How far the second row stands behind the first when a line squeezes the arc.
    pub row_gap: f32,
    pub creep_radius: f32,
    pub spot_ease: f32,
    pub spot_snap: f32,
    pub reach_spot: f32,
    pub leave_spot: f32,
    /// How soon a turn slows as he comes to face the way he wants, and how fast it builds.
    pub turn_ease: f32,
    pub turn_accel: f32,
    /// How fast the robot raider moves his stick, whole lengths a second.
    pub thumb: f32,
    /// How far a man who waits for his turn keeps from the raider, from giving no ground to giving all he can.
    pub give_way: [f32; 2],
    /// Share of his pace a man uses while he keeps his place, so that he can still go either way.
    pub stalk_pace: f32,
    pub stalk_shift: f32,
    pub chase_shift: f32,
    pub spacing: f32,
    pub spacing_push: f32,
    /// How far to either side of a fleeing raider the men behind him may run.
    pub chase_width: f32,
    pub feint_fear: f32,
    /// How much each dash they have seen teaches them to step out of the next.
    pub sight: f32,
    pub close_time: f32,
    pub shallow: f32,
    /// How far a high or deep guard moves the line, how much more a high one attacks, and how far a loaded one slides across.
    pub guard_shift: f32,
    pub guard_press: f32,
    pub guard_load: f32,
    /// How far the set-up slides across with the raider before he is in.
    pub guard_slide: f32,
    /// Nobody waits flat-footed: they drift this far to and fro.
    pub guard_sway: f32,
    /// How far apart two linked men stand, how near their hands meet, how far off a man is called over, and when a grip tears.
    pub chain_len: f32,
    pub chain_reach: f32,
    /// How far off his place a linked man lets himself be.
    pub chain_leave: f32,
    pub chain_call: f32,
    pub chain_snap: f32,
    /// How deep joined arms are, and how long before a man who let go takes a hand again.
    pub chain_thick: f32,
    pub chain_again: f32,
    /// How near a linked pair closes before both let go and dive, and how often a side that can work together sends one.
    pub chain_release: f32,
    pub chain_play: f32,
    /// How much likelier that is against a man with his back to a line.
    pub trap_chain: f32,
    /// How many raids from the end the score starts to change how both sides play.
    pub late_raids: u8,
    /// How far ahead, in seconds, a robot raider sees joined arms in his way.
    pub chain_sight: f32,
    /// Speed from which he leaps joined arms rather than ducking under them.
    pub leap_from: f32,
    /// How close to the midline the raider's men come, how far they drift across with him, and the lane they leave him.
    pub mates_line: f32,
    pub mates_drift: f32,
    pub mates_lane: f32,
    pub mates_room: f32,
    /// How far a settled man lets the play move before he walks after it, and his stick at a stroll and in a hurry.
    pub mates_leave: f32,
    pub mates_pace: [f32; 2],
    pub opening: f32,
    /// Every touch makes the rest come sooner and closer together.
    pub anger: f32,
    pub rash: f32,
    pub probe_feint: f32,

    pub levels: [Level; 4],
    pub people: [Person; 7],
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
    court: Court { half_length: 8.0, half_width: 6.2, lobby: 1.0, baulk: 4.6, bonus: 5.8 },
    body: 0.34,
    lean: 0.06,
    cheer: 1.15,
    elbows: 0.05,
    lean_in: 0.1,
    brush_speed: 1.6,
    poise_cost: 0.012,
    poise_against: 0.14,
    poise_back: 0.55,
    poise_run: 0.3,
    poise_hop: 0.2,
    set: 0.55,
    slip_wind: 0.25,
    edge: 0.5,
    edge_speed: 0.6,
    footing: 0.45,
    lean_push: 0.8,
    lean_time: 0.3,
    commit: 1.8,
    owed_pace: 2.4,
    lean_grace: 0.6,
    trap_room: 1.5,
    trap_time: 2.5,
    shove_room: 0.9,
    trap_shove: 7.0,

    raider: Gait { forward: 6.8, side: 5.0, back: 4.0, accel: 26.0, accel_top: 9.0, brake: 24.0, cut: 21.0, turn_still: 15.0, turn_run: 10.5 },
    defender: Gait { forward: 6.2, side: 4.4, back: 4.2, accel: 10.0, accel_top: 7.0, brake: 12.0, cut: 10.0, turn_still: 12.0, turn_run: 8.0 },
    led: Gait { forward: 6.2, side: 4.4, back: 4.2, accel: 19.0, accel_top: 7.0, brake: 20.0, cut: 17.0, turn_still: 12.0, turn_run: 8.0 },
    launch: 260.0,
    land: 130.0,
    dive_slide: 28.0,
    focus_range: 4.8,
    buffer_ticks: 8,

    tap_startup_ticks: 5,
    hold_ticks: 9,
    tap_range: 2.2,
    tap_active: 0.2,
    tap_lunge: 1.25,
    tap_speed: 13.0,
    tap_recover_hit: 0.14,
    tap_recover_miss: 0.3,
    tap_free: [0.08, 0.05, 0.05],
    hand_reach: 1.08,
    brush_reach: 0.86,
    arm_brake: 12.0,
    foot_reach: 1.32,
    toe_from: 2.0,
    mark_keep: 0.4,
    mark_steer: 2.6,
    steer_ease: 0.1,
    tap_power: 0.3,
    tap_stamina: 0.17,
    tap_tired: 0.6,
    set_late: 0.45,

    press_speed: 0.85,
    wary: 0.85,
    hold_back: 4.2,
    backed_out: 1.2,
    untested: 0.5,
    feint_time: 0.5,
    feint_sell: 0.6,
    feint_range: 3.2,
    feint_speed: 0.55,
    feint_stale: 0.72,
    bite_windup: 0.34,
    bite_whiff: 1.5,
    own_whiff: 0.7,
    shrug: 2.6,
    combo_window: 1.7,

    step: Evade { span: 0.32, distance: 1.9, safe: 0.2, height: 0.0 },
    spin: Evade { span: 0.44, distance: 2.1, safe: 0.3, height: 0.0 },
    leap: Evade { span: 0.56, distance: 2.9, safe: 0.12, height: 1.05 },
    leap_heed: 0.4,
    leap_land: 0.12,
    evade_stamina: 0.32,
    evade_stale: 0.9,
    stamina_regen: 0.24,
    tell_after_fake: 0.6,
    grab_stamina: 0.28,
    spent: 0.72,
    slip_fresh: 0.3,
    slip_safe: 0.22,
    slip_ticks: 30,
    slip_flow: 0.35,

    phantom_ticks: 44,
    phantom_early: 24,
    phantom_flow: 0.25,
    phantom_raider: 0.95,
    zone_reads: 2,
    zone_ticks: 220,
    zone_flow: 0.42,
    zone_raider: 1.0,
    zone_burn: 0.4,
    opening_ticks: 36,
    broke_ticks: 34,
    broke_still: 6,
    broke_flow: 0.35,
    phantom_safe: 0.4,

    stop_tap: 4,
    stop_counter: 8,
    stop_grab: 6,
    stop_burst: 6,
    stop_phantom: 5,
    stop_flow: 0.04,
    hang_ticks: 14,
    hang_flow: 0.35,
    hush_ticks: 20,
    hush_flow: 0.24,
    lead_pace: 0.9,
    doubt_line: 1.25,
    doubt_ticks: 28,
    doubt_flow: 0.35,
    finish_ticks: 32,
    finish_flow: 0.3,
    awake_flow: 0.84,
    stand_ticks: 26,
    stand_flow: 0.45,

    breath: 13.0,
    count_from: 4.0,
    feint_burn: 1.4,
    held_burn: 1.3,
    last_gasp: 1.2,
    last_step: 0.6,
    awake_burn: 0.5,
    stand_burn: 1.2,
    rally_burn: 1.5,

    meter_tag: 0.13,
    meter_phantom: 0.36,
    meter_near: 0.09,
    meter_break: 0.2,
    meter_grab: 0.2,
    meter_catch: 0.25,
    meter_slip: 0.1,
    awake_time: 6.0,
    awake_speed: 1.2,
    awake_range: 1.3,
    awake_strength: 1.9,
    awake_blast: 2.3,
    rally_time: 6.0,

    tackle: [
        Hold { range: 1.9, speed: 8.5, reach: 0.82, active: 0.2, whiff: 0.8, windup: 1.0, grip: 0.85, drag: 0.62, offset: 0.62, height: 0.25, fall: 0.8 },
        Hold { range: 1.75, speed: 8.0, reach: 0.85, active: 0.2, whiff: 0.68, windup: 0.95, grip: 1.0, drag: 0.8, offset: 0.55, height: 0.6, fall: 0.8 },
        Hold { range: 1.65, speed: 7.5, reach: 0.88, active: 0.2, whiff: 0.6, windup: 0.95, grip: 1.05, drag: 0.85, offset: 0.5, height: 1.0, fall: 0.8 },
        Hold { range: 1.5, speed: 5.5, reach: 0.95, active: 0.24, whiff: 0.5, windup: 0.9, grip: 0.95, drag: 0.55, offset: 0.52, height: 1.2, fall: 1.2 },
        Hold { range: 3.1, speed: 10.5, reach: 0.85, active: 0.3, whiff: 1.1, windup: 1.12, grip: 0.9, drag: 0.9, offset: 0.52, height: 1.05, fall: 0.6 },
    ],
    grab_min_facing: 0.1,
    clasp_ticks: 4,
    walk_in_ticks: 9,
    sprint_depth: 2.6,
    sprint_speed: 3.4,
    quick_windup: 0.1,
    coil_from: 0.17,
    coil_time: 0.6,
    coil_limit: 1.3,
    coil_grip: [-0.08, 0.2],
    coil_speed: 0.5,
    coil_dive: [2.2, 4.2],
    dive_steer: 2.4,
    dive_cone: 1.1,
    grip_start: 0.3,
    grip_least: 0.18,
    grip_open: 0.15,
    grip_join: 0.1,
    pile_reach: 0.95,
    pile_ring: 1.4,
    pile_join: 1.55,
    pile_drop: 1.5,
    crowd: 1.5,
    crowd_gap: 1.5,
    crowd_arc: 1.9,
    crowd_shift: 0.45,
    crowd_react: 0.03,
    crowd_ease: 0.8,
    crowd_turn: 10.0,
    pile_back: 3.0,
    lying: [0.8, 1.5],
    beside: 0.75,
    pile_lane: 1.5,
    pile_windup: 0.25,
    round: 2.4,
    round_from: 0.2,
    round_cost: 1.2,
    first_join: 0.0,
    take_place: 0.5,
    over_mate: [1.2, 0.75],
    go_round: 0.9,
    rally: 0.05,
    net: 0.9,
    net_from: [3.4, 2.2],
    back_up: [3.0, 4.6],
    reach_hold: 2.0,
    own_drive: 1.8,
    own_fall: 0.85,
    grip_rate: 0.19,
    grip_ramp: 0.3,
    pull: 0.24,
    heave: 0.38,
    heave_lead: 0.24,
    heave_period: 0.62,
    heave_width: 0.16,
    heave_kick: 1.2,
    tug_rest: 0.4,
    clinch: 0.34,
    own_grip: -0.1,
    own_help: 0.5,
    settle_from: 1.5,
    settle_rate: 0.5,
    drag_speed: 1.4,
    drag_share: 0.75,
    drag_keep: 0.6,
    haul: 0.17,
    reach_line: 0.4,
    stretch: 0.2,
    stretch_flat: 0.12,
    flat_time: 0.4,
    join_haul: 3.4,
    pin_clear: 1.3,
    pin_haul: 1.6,
    fall_time: 0.36,
    fall_clear: 0.2,
    fall_round: 3.2,
    abreast: 0.6,
    hold_pull: 7.8,
    fall_join: 0.3,
    fall_lands: 0.75,
    dive_lands: 0.24,
    fall_stall: 0.25,
    get_up: 0.35,
    crawl: 0.8,
    carry: 3.0,
    carry_time: 0.55,
    burst_stamina: 0.4,
    burst_radius: 1.9,
    max_holders: 3,
    heap: 2,
    heap_low: 0.4,
    heap_weight: 0.08,
    heap_gap: 0.3,
    half_length: 0.9,
    pile_clear: 1.1,
    held_clear: 1.0,
    holder_clear: 0.8,
    crowd_long: 0.6,
    heap_reach: 2.2,
    heap_offset: 0.7,
    heap_abreast: 0.45,
    heap_grip: 0.35,
    heap_side: 0.4,

    last_stand: 3,
    stand_speed: 1.1,
    stand_windup: 0.88,
    stand_grip: 1.3,
    stand_range: 1.15,

    down_time: 0.75,
    rise_time: 1.1,
    break_time: 0.3,
    climb: [1.0, 0.15],
    stagger_time: 0.5,
    chase_after: [0.06, 0.22],
    chase_from: 3.6,
    chase_windup: 0.12,
    dives_within: [1.2, 2.6],
    spent_time: 0.4,
    shrug_low: 0.8,
    jolt: [3.2, 2.6],
    blast: 2.0,
    intro: 0.6,
    result: 1.5,
    result_empty: 0.8,
    result_super: 1.9,
    result_caught: 2.5,
    wave_on: 0.6,
    tackler_up: 0.13,
    peel: 0.2,
    beaten: 0.85,
    crowded: 1.0,
    back_over: 4.0,
    stray: 0.1,
    welcome: 1.3,
    step_aside: 5.0,
    welcome_lead: 0.35,
    run_on: 1.6,
    run_on_time: 1.1,
    ease_up: 6.5,
    ease_time: 0.9,
    greet: 0.86,
    greet_from: 3.5,
    raids: 30,

    near_radius: 3.35,
    far_radius: 4.3,
    row_gap: 1.3,
    creep_radius: 1.9,
    spot_ease: 0.6,
    spot_snap: 0.15,
    reach_spot: 0.15,
    leave_spot: 0.8,
    turn_ease: 14.0,
    turn_accel: 130.0,
    thumb: 9.0,
    give_way: [1.35, 1.0],
    stalk_pace: 0.5,
    stalk_shift: 2.2,
    chase_shift: 5.0,
    spacing: 1.6,
    spacing_push: 2.2,
    chase_width: 1.8,
    feint_fear: 0.5,
    sight: 1.12,
    close_time: 1.25,
    shallow: 2.2,
    guard_shift: 1.0,
    guard_press: 1.5,
    guard_load: 0.64,
    guard_slide: 0.4,
    guard_sway: 0.55,
    chain_len: 1.3,
    chain_reach: 1.5,
    chain_leave: 0.3,
    chain_call: 3.7,
    chain_snap: 4.2,
    chain_thick: 0.2,
    chain_again: 1.1,
    chain_release: 1.9,
    chain_play: 0.6,
    trap_chain: 0.6,
    late_raids: 8,
    chain_sight: 0.45,
    leap_from: 3.5,
    mates_line: 0.9,
    mates_drift: 0.35,
    mates_lane: 1.3,
    mates_room: 1.3,
    mates_leave: 0.7,
    mates_pace: [0.2, 0.42],
    opening: 7.0,
    anger: 0.55,
    rash: 1.4,
    probe_feint: 0.65,

    levels: [
        Level {
            reaction_ticks: 19,
            windup: 0.66,
            coordination: 0.2,
            gap: [1.8, 3.2],
            aim_error: 0.32,
            lead: 0.35,
            feint: 0.2,
            evade: 0.5,
            join_delay: 0.2,
            heat: 0.3,
            nerve: 0.55,
            lull: 1.5,
            guards: 2,
            cutoff: 0.7,
            phantom_window: 0.24,
            tell: 0.5,
            slip: 0.9,
            pounce: 0.5,
            brace: 1.2,
            bite: 0.85,
            beat: 0.5,
            second: 0.55,
        },
        Level {
            reaction_ticks: 14,
            windup: 0.58,
            coordination: 0.6,
            gap: [2.6, 4.8],
            aim_error: 0.1,
            lead: 0.92,
            feint: 0.45,
            evade: 0.75,
            join_delay: 0.15,
            heat: 0.42,
            nerve: 0.75,
            lull: 1.2,
            guards: 3,
            cutoff: 0.85,
            phantom_window: 0.21,
            tell: 0.4,
            slip: 1.0,
            pounce: 0.8,
            brace: 0.7,
            bite: 0.65,
            beat: 0.15,
            second: 0.4,
        },
        Level {
            reaction_ticks: 10,
            windup: 0.48,
            coordination: 0.95,
            gap: [2.4, 4.6],
            aim_error: 0.05,
            lead: 1.0,
            feint: 0.5,
            evade: 0.95,
            join_delay: 0.18,
            heat: 0.45,
            nerve: 0.95,
            lull: 0.9,
            guards: 3,
            cutoff: 0.92,
            phantom_window: 0.18,
            tell: 0.3,
            slip: 1.0,
            pounce: 0.9,
            brace: 0.45,
            bite: 0.5,
            beat: -0.05,
            second: 0.3,
        },
        Level {
            reaction_ticks: 19,
            windup: 0.7,
            coordination: 0.0,
            gap: [3.0, 5.0],
            aim_error: 0.4,
            lead: 0.2,
            feint: 0.0,
            evade: 0.0,
            join_delay: 0.2,
            heat: 0.12,
            nerve: 0.4,
            lull: 6.0,
            guards: 1,
            cutoff: 0.45,
            phantom_window: 0.28,
            tell: 0.55,
            slip: 0.6,
            pounce: 0.15,
            brace: 2.0,
            bite: 1.0,
            beat: 0.8,
            second: 0.8,
        },
    ],
    people: [
        Person { aggression: 0.5, nerve: 0.8, patience: 0.7, creep: 1.0, feint: 0.3, solo: 0.0, radius: 0.0, favourite: Some(TackleKind::Waist), favour: 0.3 },
        Person { aggression: 1.0, nerve: 1.0, patience: 0.1, creep: 0.4, feint: 0.5, solo: 0.5, radius: -0.3, favourite: Some(TackleKind::Dash), favour: 0.5 },
        Person { aggression: 0.5, nerve: 0.9, patience: 0.6, creep: 0.2, feint: 0.3, solo: 0.0, radius: 0.0, favourite: Some(TackleKind::Block), favour: 0.5 },
        Person { aggression: 0.6, nerve: 0.9, patience: 0.6, creep: 0.5, feint: 0.9, solo: 0.0, radius: 0.1, favourite: None, favour: 0.0 },
        Person { aggression: 0.3, nerve: 0.8, patience: 1.0, creep: 0.6, feint: 0.1, solo: 0.0, radius: 0.2, favourite: Some(TackleKind::Thigh), favour: 0.4 },
        Person { aggression: 0.35, nerve: 0.4, patience: 0.4, creep: 0.5, feint: 0.4, solo: 0.04, radius: 0.35, favourite: None, favour: 0.0 },
        Person { aggression: 0.75, nerve: 0.8, patience: 0.4, creep: 0.9, feint: 0.2, solo: 0.03, radius: -0.1, favourite: Some(TackleKind::Ankle), favour: 0.95 },
    ],
};

impl Tune {
    pub fn level(&self, d: Difficulty) -> &Level {
        &self.levels[d as usize]
    }
    pub fn person(&self, p: Temper) -> &Person {
        &self.people[p as usize]
    }
    pub fn hold(&self, k: TackleKind) -> &Hold {
        &self.tackle[k as usize]
    }
}
