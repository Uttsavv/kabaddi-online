use crate::math::V2;
use crate::wire::codes;

codes! {
    pub enum Act {
        Move = "move", Feint = "feint", Strike = "strike", Dodge = "dodge", Leap = "leap",
        Struggle = "struggle", Burst = "burst", Windup = "windup", Tackle = "tackle", Whiff = "whiff", Hold = "hold",
        Blown = "blown", Stagger = "stagger", Down = "down", Rise = "rise", Pinned = "pinned", Awaken = "awaken",
        Celebrate = "celebrate", Dejected = "dejected", Ready = "ready", Bench = "bench", Watch = "watch",
    }
    pub enum Limb { HandL = "handL", HandR = "handR", FootL = "footL", FootR = "footR" }
    pub enum TackleKind { Ankle = "ankle", Thigh = "thigh", Waist = "waist", Block = "block", Dash = "dash" }
    pub enum Phase { Intro = "intro", Raid = "raid", Result = "result", Over = "over" }
    pub enum Outcome { Escape = "escape", Caught = "caught", Breathless = "breathless", Out = "out", Empty = "empty" }
    pub enum EvadeKind { Step = "step", Spin = "spin", Leap = "leap" }
    pub enum Mode { Raid = "raid", Match = "match", LineUp = "lineUp" }
    pub enum Difficulty { Easy = "easy", Normal = "normal", Hard = "hard", First = "first" }
    pub enum Skill { Idle = "idle", Basher = "basher", Competent = "competent", Expert = "expert" }
    pub enum Temper {
        Ghost = "ghost", Hothead = "hothead", Wall = "wall", Captain = "captain", Patient = "patient", Rookie = "rookie", Hunter = "hunter",
    }
    pub enum Guard { Even = "even", High = "high", Deep = "deep", Loaded = "loaded" }
    pub enum Plan { Stalk = "stalk", Close = "close", Feint = "feint", Commit = "commit", Recoil = "recoil" }
    pub enum EventKind {
        Feint = "feint", Bite = "bite", Awaken = "awaken", Dodge = "dodge", LeapOver = "leapOver",
        CrossedMidline = "crossedMidline", Baulk = "baulk", Bonus = "bonus", Burst = "burst",
        Strike = "strike", Tag = "tag", Phantom = "phantom", Zone = "zone", Broke = "broke", Telegraph = "telegraph", TackleMiss = "tackleMiss",
        Grab = "grab", BreakFree = "breakFree", Land = "land", Stray = "stray", RaidEnd = "raidEnd",
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Input {
    pub stick: V2,
    pub attack: bool,
    pub evade: bool,
    pub awaken: bool,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Event {
    pub kind: EventKind,
    pub actor: i8,
    pub target: i8,
    pub limb: Limb,
    pub tackle: TackleKind,
    pub outcome: Outcome,
    pub power: f32,
    pub count: u8,
    pub pos: V2,
    pub y: f32,
    pub dir: V2,
    pub side: u8,
    pub super_raid: bool,
    pub super_tackle: bool,
}
