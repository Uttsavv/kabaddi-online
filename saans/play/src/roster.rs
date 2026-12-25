use saans_rules::{SQUAD, Side};

#[derive(Clone, Copy, Debug)]
pub struct Athlete {
    pub name: &'static str,
    pub number: u8,
    pub speed: f32,
    pub reach: f32,
    pub power: f32,
}

const fn athlete(name: &'static str, number: u8, speed: f32, reach: f32, power: f32) -> Athlete {
    Athlete {
        name,
        number,
        speed,
        reach,
        power,
    }
}

pub const TEAM_NAMES: [&str; 2] = ["Monsoon", "Ember"];

/// Index is also the defensive position: corner, in, cover, centre, cover, in, corner.
const SQUADS: [[Athlete; SQUAD]; 2] = [
    [
        athlete("Tenzin Lama", 4, 0.98, 0.96, 1.08),
        athlete("Kabir Solanki", 11, 1.03, 1.02, 0.95),
        athlete("Veer Rathod", 7, 1.10, 1.05, 0.96),
        athlete("Jai Thakur", 1, 0.93, 1.02, 1.16),
        athlete("Ishaan Bora", 10, 1.06, 0.98, 0.94),
        athlete("Dhruv Nair", 5, 1.01, 1.06, 1.0),
        athlete("Samar Gill", 3, 0.96, 1.0, 1.12),
    ],
    [
        athlete("Moksh Rana", 2, 0.97, 0.98, 1.1),
        athlete("Farhan Qazi", 8, 1.04, 1.0, 0.96),
        athlete("Rudra Shinde", 9, 1.08, 1.08, 1.0),
        athlete("Karan Deswal", 6, 0.92, 1.02, 1.18),
        athlete("Yug Barman", 12, 1.07, 0.97, 0.92),
        athlete("Aryan Pillai", 14, 1.02, 1.04, 0.98),
        athlete("Nikhil Hooda", 16, 0.95, 1.01, 1.12),
    ],
];

#[must_use]
pub fn athlete_of(side: Side, player: usize) -> &'static Athlete {
    &SQUADS[side.index()][player]
}
