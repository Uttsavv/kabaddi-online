use glam::Vec2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tackle {
    Ankle,
    Waist,
    Dash,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dodge {
    Jump,
    Duck,
    Side,
}

impl Tackle {
    pub const ALL: [Tackle; 3] = [Tackle::Ankle, Tackle::Waist, Tackle::Dash];

    #[must_use]
    pub fn beaten_by(self) -> Dodge {
        match self {
            Tackle::Ankle => Dodge::Jump,
            Tackle::Waist => Dodge::Duck,
            Tackle::Dash => Dodge::Side,
        }
    }

    #[must_use]
    pub fn lunge_seconds(self) -> f32 {
        match self {
            Tackle::Ankle => 0.34,
            Tackle::Waist => 0.30,
            Tackle::Dash => 0.32,
        }
    }

    #[must_use]
    pub fn lunge_speed(self) -> f32 {
        match self {
            Tackle::Ankle => 6.6,
            Tackle::Waist => 5.8,
            Tackle::Dash => 7.4,
        }
    }

    #[must_use]
    pub fn radius(self) -> f32 {
        match self {
            Tackle::Ankle => 0.62,
            Tackle::Waist => 0.78,
            Tackle::Dash => 0.66,
        }
    }
}

impl Dodge {
    pub const ALL: [Dodge; 3] = [Dodge::Jump, Dodge::Duck, Dodge::Side];

    #[must_use]
    pub fn seconds(self) -> f32 {
        match self {
            Dodge::Jump => 0.62,
            Dodge::Duck => 0.54,
            Dodge::Side => 0.40,
        }
    }

    #[must_use]
    pub fn speed(self) -> f32 {
        match self {
            Dodge::Jump => 4.4,
            Dodge::Duck => 3.9,
            Dodge::Side => 6.4,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Limb {
    Hand,
    Toe,
}

impl Limb {
    #[must_use]
    pub fn reach(self) -> f32 {
        match self {
            Limb::Hand => 1.2,
            Limb::Toe => 1.6,
        }
    }

    #[must_use]
    pub fn seconds(self) -> f32 {
        match self {
            Limb::Hand => 0.36,
            Limb::Toe => 0.56,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    Touch,
    Dodge(Dodge),
    Tackle(Tackle),
    Chain,
    Zone,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Input {
    pub steer: Vec2,
    pub act: Option<Act>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    Rookie,
    Pro,
    Legend,
}

impl Level {
    pub(crate) fn windup(self) -> f32 {
        match self {
            Level::Rookie => 0.62,
            Level::Pro => 0.46,
            Level::Legend => 0.34,
        }
    }

    pub(crate) fn aggression(self) -> f32 {
        match self {
            Level::Rookie => 0.8,
            Level::Pro => 1.5,
            Level::Legend => 2.3,
        }
    }

    pub(crate) fn reading(self) -> f32 {
        match self {
            Level::Rookie => 0.50,
            Level::Pro => 0.74,
            Level::Legend => 0.93,
        }
    }

    pub(crate) fn read_slowdown(self) -> f32 {
        match self {
            Level::Rookie => 0.42,
            Level::Pro => 0.58,
            Level::Legend => 0.74,
        }
    }

    pub(crate) fn grip(self) -> f32 {
        match self {
            Level::Rookie => 1.15,
            Level::Pro => 1.65,
            Level::Legend => 2.2,
        }
    }

    /// How much quicker computer athletes are than their own ratings.
    pub(crate) fn legs(self) -> f32 {
        match self {
            Level::Rookie => 0.98,
            Level::Pro => 1.08,
            Level::Legend => 1.17,
        }
    }

    /// Chance that a tackle changes shape halfway through its windup.
    pub(crate) fn feint(self) -> f32 {
        match self {
            Level::Rookie => 0.0,
            Level::Pro => 0.12,
            Level::Legend => 0.28,
        }
    }
}
