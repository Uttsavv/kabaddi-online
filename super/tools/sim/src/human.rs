//! People at a phone: they see late, point in eight rough directions, misjudge distance, let go late and mash.
use std::collections::VecDeque;
use std::f32::consts::{FRAC_PI_4, PI};
use super_sim::kinds::*;
use super_sim::math::{Rng, V2, v2, wrap};
use super_sim::tune::{T, TICK};
use super_sim::world::{Player, Sim, World};

macro_rules! names {
    ($n:ident { $($v:ident = $s:literal),* $(,)? }) => {
        #[derive(Clone, Copy, PartialEq, Eq, Debug)]
        pub enum $n { $($v),* }
        impl $n {
            pub const ALL: &'static [$n] = &[$($n::$v),*];
            pub const NAMES: &'static [&'static str] = &[$($s),*];
        }
    };
}

names!(Style {
    First = "first-timer", Casual = "casual", Good = "good", Careful = "careful",
    Tapper = "tap spam", Dasher = "dash spam", Dodger = "evade spam", Hugger = "midline", Runner = "straight in", Edger = "sideline", Hoarder = "awaken hoard",
});

struct Hands {
    react: [f32; 2],
    notice: f32,
    timing: f32,
    aim: f32,
    misjudge: f32,
    press: [f32; 2],
    gap: [f32; 2],
    charges: f32,
    greed: [f32; 2],
    mash: [f32; 2],
    skilled: bool,
    /// How often he steers nowhere in particular while he works out what to do.
    lost: f32,
}

const FIRST: Hands = Hands {
    react: [17.0, 24.0],
    notice: 0.45,
    timing: 5.0,
    aim: 0.3,
    misjudge: 0.28,
    press: [5.0, 17.0],
    gap: [0.3, 0.8],
    charges: 0.15,
    greed: [0.6, 2.2],
    mash: [8.0, 16.0],
    skilled: false,
    lost: 0.22,
};
const CASUAL: Hands = Hands {
    react: [15.0, 20.0],
    notice: 0.68,
    timing: 4.0,
    aim: 0.2,
    misjudge: 0.18,
    press: [4.0, 12.0],
    gap: [0.25, 0.5],
    charges: 0.35,
    greed: [1.0, 3.4],
    mash: [7.0, 13.0],
    skilled: false,
    lost: 0.08,
};
const GOOD: Hands = Hands {
    react: [14.0, 18.0],
    notice: 0.8,
    timing: 3.0,
    aim: 0.12,
    misjudge: 0.1,
    press: [4.0, 8.0],
    gap: [0.2, 0.35],
    charges: 0.6,
    greed: [1.7, 5.2],
    mash: [7.0, 10.0],
    skilled: true,
    lost: 0.02,
};

/// Takes his time: waits for an opening, touches one or two and goes home.
const CAREFUL: Hands = Hands {
    greed: [0.6, 2.4],
    charges: 0.12,
    ..CASUAL
};

impl Style {
    fn hands(self) -> &'static Hands {
        match self {
            Style::First => &FIRST,
            Style::Good | Style::Hoarder => &GOOD,
            Style::Careful => &CAREFUL,
            // A spammer is an ordinary player with one idea.
            _ => &CASUAL,
        }
    }
}

const SEEN: usize = 32;
const HOME: V2 = v2(-1.0, 0.0);

pub struct Human {
    style: Style,
    rng: Rng,
    seen: VecDeque<World>,
    react: usize,
    /// What the thumb is on its way to, and when it gets there.
    thumb: VecDeque<V2>,
    point: V2,
    next_point: u32,
    attack_for: i32,
    evade_for: i32,
    awaken_for: i32,
    rest: i32,
    evade_in: i32,
    noticed: [u32; 14],
    want: u8,
    going_home: i32,
    eye: f32,
    wander: f32,
    raid: u8,
    tick: u32,
    pub seat: i8,
}

impl Human {
    pub fn new(style: Style, seed: u32) -> Human {
        Human {
            style,
            rng: Rng::new(seed.wrapping_mul(977) + 5),
            seen: VecDeque::new(),
            react: 17,
            thumb: VecDeque::new(),
            point: V2::ZERO,
            next_point: 0,
            attack_for: 0,
            evade_for: 0,
            awaken_for: 0,
            rest: 0,
            evade_in: -1,
            noticed: [0; 14],
            want: 1,
            going_home: 0,
            eye: 1.0,
            wander: 0.0,
            raid: 0,
            tick: 0,
            seat: -1,
        }
    }

    fn normal(&mut self) -> f32 {
        (self.rng.signed() + self.rng.signed() + self.rng.signed()) * 0.8
    }
    fn pick(&mut self, r: [f32; 2]) -> f32 {
        self.rng.range(r[0], r[1])
    }

    /// One tick of play for whoever this person's side needs him to be.
    pub fn play(&mut self, s: &Sim, side: u8) -> (usize, Input) {
        self.tick += 1;
        if self.raid != s.raid_no {
            self.raid = s.raid_no;
            let h = self.style.hands();
            self.want = self.pick(h.greed).round().max(1.0) as u8;
            self.going_home = 0;
            self.seat = -1;
            self.seen.clear();
            self.thumb.clear();
            self.attack_for = 0;
            self.evade_in = -1;
            self.rest = 20;
            self.noticed = [0; 14];
            self.wander = self.rng.signed() * 2.0;
        }
        self.seat = s.best_placed(side, self.seat);
        self.seen.push_back(s.w);
        if self.seen.len() > SEEN {
            self.seen.pop_front();
        }
        let who = self.seat.max(0) as usize;
        if s.phase != Phase::Raid {
            return (who, Input::default());
        }
        let ago = self.react.min(self.seen.len() - 1);
        let old = self.seen[self.seen.len() - 1 - ago];
        let stick = if side == s.raiding {
            self.raid(s, &old)
        } else {
            self.defend(s, &old, who)
        };
        if self.tick >= self.next_point {
            let h = self.style.hands();
            self.next_point = self.tick + self.rng.range(7.0, 14.0) as u32;
            let react = self.pick(h.react);
            self.react = react as usize;
            let off = self.normal() * h.aim;
            let lost = side == s.raiding && self.rng.chance(h.lost) && s.r().act != Act::Struggle;
            let stick = if lost {
                V2::from_yaw(self.rng.signed() * PI) * self.rng.range(0.0, 1.0)
            } else {
                stick
            };
            self.point = if stick.len() < 0.2 {
                V2::ZERO
            } else {
                V2::from_yaw((stick.yaw() / FRAC_PI_4).round() * FRAC_PI_4 + off)
                    * stick.len().min(1.0)
            };
        }
        self.thumb.push_back(self.point);
        let stick = if self.thumb.len() > 4 {
            self.thumb.pop_front().unwrap_or_default()
        } else {
            V2::ZERO
        };
        self.rest -= 1;
        self.attack_for -= 1;
        self.evade_for -= 1;
        self.awaken_for -= 1;
        self.evade_in -= 1;
        if self.evade_in == 0 {
            self.evade_for = 5;
        }
        let turn = if s.raiding == 1 { -1.0 } else { 1.0 };
        (
            who,
            Input {
                stick: stick * turn,
                attack: self.attack_for > 0,
                evade: self.evade_for > 0,
                awaken: self.awaken_for > 0,
            },
        )
    }

    fn tap(&mut self) {
        if self.rest > 0 || self.attack_for > 0 {
            return;
        }
        let h = self.style.hands();
        self.attack_for = self.pick(h.press) as i32;
        self.rest = self.attack_for + (self.pick(h.gap) / TICK) as i32;
        self.eye = 1.0 + self.normal() * h.misjudge;
    }

    fn hold(&mut self, seconds: f32) {
        if self.rest > 0 || self.attack_for > 0 {
            return;
        }
        self.attack_for = (seconds / TICK) as i32;
        self.rest = self.attack_for + 24;
    }

    /// The camera sits behind the raider, so what is behind him is off the screen unless the threat mark shows it.
    fn visible(&mut self, old: &World, i: usize) -> bool {
        let gap = old.p[i].pos - old.r().pos;
        let front = if old.r().vel.x < -2.5 {
            gap.x < 2.0
        } else {
            gap.x > -1.2
        };
        front || old.threat.dot(gap) > 0.7 * gap.len() && self.rng.chance(0.06)
    }

    fn watch(&mut self, s: &Sim, old: &World) {
        let h = self.style.hands();
        for i in s.defenders() {
            let d = old.p[i];
            let telling =
                matches!(d.act, Act::Windup | Act::Tackle) && (d.pos - old.r().pos).len() < 3.4;
            if !telling {
                self.noticed[i] = 0;
                continue;
            }
            if self.noticed[i] != 0 || !self.visible(old, i) {
                continue;
            }
            self.noticed[i] = 1;
            if !self.rng.chance(h.notice) || self.evade_in > 0 {
                continue;
            }
            // A practised thumb waits for the dive; a new one goes at the first twitch.
            let left = if d.act == Act::Windup {
                (d.act_span - d.act_t) / TICK - self.react as f32
            } else {
                0.0
            };
            let wait = if h.skilled {
                left - 5.0 + self.normal() * h.timing
            } else {
                self.normal().abs() * h.timing + left * 0.3
            };
            self.evade_in = wait.max(1.0) as i32;
        }
    }

    fn raid(&mut self, s: &Sim, old: &World) -> V2 {
        let h = self.style.hands();
        let r = *s.r();
        let skilled = h.skilled;
        if s.meter[s.raiding as usize] >= 1.0 && self.awaken_for < -30 {
            let ask = match self.style {
                Style::First => self.rng.chance(0.01),
                Style::Casual => self.rng.chance(0.03),
                Style::Hoarder => {
                    (s.danger > 0.85 || r.act == Act::Struggle && s.grip > 0.6)
                        && self.rng.chance(0.1)
                }
                _ => (s.danger > 0.4 || r.act == Act::Struggle) && self.rng.chance(0.1),
            };
            if ask {
                self.awaken_for = 6;
            }
        }
        if old.r().act == Act::Struggle && r.act == Act::Struggle {
            if skilled
                && s.holders() >= 2
                && r.stamina > T.burst_stamina
                && s.grip < 0.65
                && r.pos.x > 1.7
            {
                self.hold(T.burst_time + 0.12);
            }
            if self.rest <= 0 && self.attack_for <= 0 {
                self.attack_for = 4;
                self.rest = self.pick(h.mash) as i32;
            }
            return HOME;
        }
        self.watch(s, old);
        let eye = self.eye;
        let mut foes: Vec<(f32, Player)> = s
            .defenders()
            .filter(|&i| {
                old.p[i].active()
                    && !matches!(old.p[i].act, Act::Blown | Act::Down)
                    && self.visible(old, i)
            })
            .map(|i| ((old.p[i].pos - r.pos).len() * eye, old.p[i]))
            .collect();
        foes.sort_by(|a, b| a.0.total_cmp(&b.0));
        let need = r.pos.x / 5.5 + if skilled { 2.5 } else { 1.5 };
        let done = old.tags >= self.want
            || old.breath < need + 1.0
            || skilled && old.tags >= 1 && old.danger > 0.7 && r.primed_t <= 0.0;
        if done && self.going_home == 0 {
            self.going_home = 1;
        } else if self.going_home > 0 {
            self.going_home += 1;
        }
        let homing = self.going_home > if skilled { 1 } else { 14 }
            && !(skilled && r.primed_t > 0.5 && old.tags < 4);
        match self.style {
            Style::Dasher => return self.dash_spam(s, &foes, homing),
            Style::Tapper => {
                if self.rest <= 0 {
                    self.attack_for = 4;
                    self.rest = 11;
                }
            }
            Style::Dodger => {
                if self.evade_for < -14 {
                    self.evade_for = 4;
                }
            }
            Style::Hugger => return self.hug(s, &foes),
            Style::Runner => {
                self.evade_in = -1;
                return if homing || r.pos.x > T.court.bonus + 0.2 || self.going_home > 1 {
                    self.go_home(s)
                } else {
                    v2(1.0, self.wander * 0.3)
                };
            }
            Style::Edger => {
                let wide = (s.side_line() - 0.3) * self.wander.signum();
                if homing {
                    return v2(-1.0, (wide - r.pos.z) * 2.0);
                }
                if foes.first().is_some_and(|f| f.0 < 2.1) {
                    self.tap();
                }
                return v2(
                    if r.pos.x < 3.2 { 1.0 } else { 0.0 },
                    (wide - r.pos.z) * 2.0,
                );
            }
            _ => {}
        }
        if homing {
            if let Some((d, p)) = foes.first()
                && *d < 1.9
                && p.pos.x < r.pos.x + 0.3
            {
                self.tap();
            }
            return if skilled {
                self.gap_home(s, &foes)
            } else {
                self.go_home(s)
            };
        }
        let Some(&(dist, p)) = foes.iter().find(|(_, p)| !p.touched).or(foes.first()) else {
            return v2(1.0, 0.0);
        };
        let way = (p.pos - r.pos).norm_or(v2(1.0, 0.0));
        if r.primed_t > 0.0 && dist < 5.0 && old.r().primed_t > 0.0 {
            self.tap();
            return way;
        }
        if self.style == Style::Careful {
            return self.probe(s, old, dist, &p);
        }
        if dist < T.tap_range - 0.1 {
            self.tap();
        } else if dist < 5.2 && r.pos.x > 0.3 && self.rng.chance(h.charges * TICK) {
            let secs = if skilled {
                self.rng.range(0.75, 1.05)
            } else {
                self.rng.range(0.2, 1.2)
            };
            self.hold(secs);
        }
        if skilled && r.act != Act::Charge {
            // He dances outside their reach and goes in when one shows him an opening.
            self.wander += TICK * 2.2;
            let ripe = matches!(p.act, Act::Whiff | Act::Stagger | Act::Windup)
                || old.time > 6.0
                || old.tags > 0;
            if !ripe && dist < 2.7 {
                return way * -0.4 + way.right() * self.wander.sin();
            }
        }
        if self.style == Style::First && self.rng.chance(0.1 * TICK) {
            self.evade_for = 6;
        }
        way
    }

    /// Works along the edge of their reach until somebody opens up, less patiently as his breath goes.
    fn probe(&mut self, s: &Sim, old: &World, dist: f32, p: &Player) -> V2 {
        let r = s.r();
        let way = (p.pos - r.pos).norm_or(v2(1.0, 0.0));
        let nerve = 0.85 - 0.03 * s.time;
        if dist < T.tap_range - 0.1 && old.opening(p.id as usize) > nerve {
            self.tap();
            return way;
        }
        let looking = old.threat != V2::ZERO && self.rng.chance(0.4);
        if looking {
            return old.threat * 0.35 + v2(-0.35, 0.0);
        }
        self.wander += TICK * 2.0;
        let near = 2.5 - 0.06 * s.time;
        let push = ((dist - near) * 0.6).clamp(-0.8, 0.42 + 0.03 * s.time);
        let sway = way.right() * (self.wander.sin() * 0.55);
        let inside = v2(0.0, -r.pos.z * 0.12);
        way * push + sway + inside
    }

    fn dash_spam(&mut self, s: &Sim, foes: &[(f32, Player)], homing: bool) -> V2 {
        self.evade_in = -1;
        let r = s.r();
        if r.pos.x > 0.4 || !homing {
            self.hold(1.0);
        }
        if homing {
            return HOME;
        }
        foes.first()
            .map_or(v2(1.0, 0.0), |f| (f.1.pos - r.pos).norm_or(HOME))
    }

    fn hug(&mut self, s: &Sim, foes: &[(f32, Player)]) -> V2 {
        let r = s.r();
        let near = foes.first().copied();
        if near.is_some_and(|f| f.0 < 2.2) {
            self.tap();
        }
        if s.tags > 0 {
            return HOME;
        }
        v2(
            if r.pos.x > 0.9 { -0.6 } else { 0.6 },
            near.map_or(0.0, |f| (f.1.pos.z - r.pos.z).clamp(-1.0, 1.0)),
        )
    }

    fn go_home(&mut self, s: &Sim) -> V2 {
        let r = s.r();
        v2(
            -1.0,
            if r.pos.z.abs() > s.side_line() - 0.7 {
                -0.4 * r.pos.z.signum()
            } else {
                0.0
            },
        )
    }

    fn gap_home(&mut self, s: &Sim, foes: &[(f32, Player)]) -> V2 {
        let r = s.r();
        let line = s.side_line() - 0.5;
        let mut best = HOME;
        let mut top = f32::MIN;
        for k in -2..=2 {
            let way = V2::from_yaw(PI + k as f32 * FRAC_PI_4 * 0.8);
            let to = r.pos + way * 1.8;
            let mut score = -way.x - 3.0 * (to.z.abs() - line).max(0.0);
            for (_, p) in foes {
                score -= (2.0 - (p.pos + p.vel * 0.2 - to).len()).max(0.0) * 0.8;
            }
            if score > top {
                top = score;
                best = way;
            }
        }
        best
    }

    fn defend(&mut self, s: &Sim, old: &World, who: usize) -> V2 {
        let h = self.style.hands();
        let me = s.p[who];
        let r = old.r();
        let gap = r.pos - me.pos;
        let dist = gap.len() * self.eye;
        let way = gap.norm_or(HOME);
        if s.meter[me.side as usize] >= 1.0
            && self.awaken_for < -30
            && r.pos.x > 1.5
            && self.rng.chance(0.03)
        {
            self.awaken_for = 6;
        }
        if me.act == Act::Hold {
            return v2(1.0, 0.0);
        }
        if r.act == Act::Struggle {
            if dist < 2.0 {
                self.tap();
            }
            return way;
        }
        if !h.skilled {
            if dist < 2.0 {
                self.tap();
            } else if dist < 3.6 && self.rng.chance(0.9 * TICK) {
                let secs = self.rng.range(0.25, 0.9);
                self.hold(secs);
            }
            return if dist < 1.1 { V2::ZERO } else { way };
        }
        let open = match r.act {
            Act::Strike => !r.live && r.launched,
            Act::Charge => true,
            Act::Dodge | Act::Leap | Act::Slide => r.act_t > r.act_span * 0.5,
            _ => false,
        };
        let fleeing = r.vel.x < -2.0;
        if me.open_coil {
            if me.charge > 0.25 && (dist < 3.4 && (open || fleeing) || dist < 2.4) {
                self.attack_for = self.attack_for.min(1);
            }
            return way * 0.5;
        }
        if dist < 1.7 && (open || fleeing || wrap(r.yaw - (-way).yaw()).abs() > 1.0) {
            self.tap();
        } else if dist < 3.2 && self.rest <= 0 {
            self.hold(1.1);
        }
        let goal = r.pos + v2(if fleeing { -1.5 } else { -0.6 }, 0.0) - way * 2.0;
        (goal - me.pos).clamp_len(1.0)
    }
}
