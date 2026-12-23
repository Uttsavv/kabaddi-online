use crate::math::V2;
use crate::wire::codes;

codes! {
    pub enum Act {
        Move = "move", Strike = "strike", Feint = "feint", Dodge = "dodge", Leap = "leap", Slide = "slide", Struggle = "struggle",
        Windup = "windup", Tackle = "tackle", Whiff = "whiff", Hold = "hold", Blown = "blown", Stagger = "stagger", Down = "down", Rise = "rise",
        Pinned = "pinned", Touched = "touched", Celebrate = "celebrate", Dejected = "dejected", Ready = "ready", Bench = "bench",
    }
    pub enum Limb { HandL = "handL", HandR = "handR", FootL = "footL", FootR = "footR" }
    pub enum TackleKind { Ankle = "ankle", Thigh = "thigh", Waist = "waist", Block = "block", Dash = "dash" }
    pub enum Role { CornerL = "cornerL", InL = "inL", CoverL = "coverL", Centre = "centre", CoverR = "coverR", InR = "inR", CornerR = "cornerR" }
    pub enum Play { Shape = "shape", Bait = "bait", Squeeze = "squeeze", Dash = "dash", Gate = "gate", Box = "box" }
    pub enum Phase { Intro = "intro", Raid = "raid", Result = "result", Over = "over" }
    pub enum Outcome { Escape = "escape", Caught = "caught", Breathless = "breathless", Out = "out", Empty = "empty" }
    pub enum Mode { Raid = "raid", Match = "match", Lesson = "lesson" }
    pub enum Lesson { Wait = "wait", Offer = "offer", Tackle = "tackle", Home = "home", Watch = "watch", Reach = "reach", Guard = "guard", Open = "open" }
    pub enum Difficulty { Easy = "easy", Normal = "normal", Hard = "hard" }
    pub enum Skill { Idle = "idle", Rookie = "rookie", Competent = "competent", Expert = "expert" }
    pub enum Style { Any = "any", Reach = "reach", Sprinter = "sprinter", Dubki = "dubki", Patient = "patient" }
    pub enum Job { Shape = "shape", Go = "go", Gate = "gate", Chase = "chase" }
    pub enum EventKind {
        Feint = "feint", Dodge = "dodge", LeapOver = "leapOver", Dubki = "dubki", CrossedMidline = "crossedMidline", Baulk = "baulk", Bonus = "bonus",
        Strike = "strike", Tag = "tag", Perfect = "perfect", Telegraph = "telegraph", TackleMiss = "tackleMiss", Grab = "grab", BreakFree = "breakFree",
        Land = "land", Play = "play", RaidEnd = "raidEnd",
        Burst = "burst", Awaken = "awaken", Stray = "stray",
    }
}

impl Role {
    /// +1 on the left of the defence, -1 on its right, 0 in the middle. Left is +z.
    pub fn side(self) -> f32 {
        match self {
            Role::CornerL | Role::InL | Role::CoverL => 1.0,
            Role::Centre => 0.0,
            _ => -1.0,
        }
    }
    pub fn corner(self) -> bool {
        matches!(self, Role::CornerL | Role::CornerR)
    }
    pub fn inner(self) -> bool {
        matches!(self, Role::InL | Role::InR)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Input {
    pub stick: V2,
    pub touch: bool,
    pub dodge: bool,
    pub burst: bool,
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
    pub play: Play,
    pub power: f32,
    pub count: u8,
    pub pos: V2,
    pub y: f32,
    pub dir: V2,
    pub side: u8,
    pub super_raid: bool,
    pub super_tackle: bool,
}
