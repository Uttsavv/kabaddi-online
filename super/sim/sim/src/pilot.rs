use crate::kinds::*;
use crate::math::*;
use crate::sense::in_sight;
use crate::tune::{T, TICK};
use crate::world::*;

struct Craft {
    reaction: f32,
    respond: f32,
    evade_eta: [f32; 2],
    greed: [f32; 2],
    tap_gap: [f32; 2],
    beat: [f32; 2],
    feints: f32,
    margin: f32,
    wait: [f32; 2],
}

const CRAFT: [Craft; 4] = [
    Craft { reaction: 9.0, respond: 0.0, evade_eta: [0.0, 0.0], greed: [1.0, 1.0], tap_gap: [9.0, 9.0], beat: [9.0, 9.0], feints: 0.0, margin: 0.0, wait: [0.0, 0.0] },
    Craft { reaction: 0.3, respond: 0.22, evade_eta: [0.0, 0.4], greed: [0.6, 1.9], tap_gap: [0.25, 0.55], beat: [-0.34, 0.12], feints: 0.1, margin: 1.5, wait: [3.5, 9.0] },
    Craft { reaction: 0.23, respond: 0.62, evade_eta: [0.06, 0.32], greed: [0.9, 2.9], tap_gap: [0.2, 0.4], beat: [-0.18, 0.12], feints: 0.4, margin: 2.5, wait: [3.5, 9.0] },
    Craft { reaction: 0.17, respond: 0.86, evade_eta: [0.05, 0.2], greed: [1.2, 4.2], tap_gap: [0.16, 0.26], beat: [-0.09, 0.08], feints: 0.7, margin: 3.0, wait: [3.5, 9.0] },
];

const HOME: V2 = v2(-1.0, 0.0);

impl Sim {
    pub(crate) fn pilot_reset(&mut self) {
        let c = &CRAFT[self.config.skill as usize];
        let want = self.w.rng.range(c.greed[0], c.greed[1]);
        let weave = self.w.rng.range(0.0, TAU);
        let bait_t = self.w.rng.range(c.wait[0], c.wait[1]);
        let lead = self.score[self.raiding as usize] as i32 - self.score[1 - self.raiding as usize] as i32;
        let late = self.config.mode == Mode::Match && self.raid_no + T.late_raids > self.raids();
        // Ahead near the end one touch is plenty; behind, it is not. On a do-or-die raid he may not come home with nothing.
        let want = match (late, lead) {
            (true, 4..) => want.min(1.0),
            (true, ..=-4) => want + 1.0,
            _ => want,
        };
        self.pilot = Pilot { want: libm::roundf(want).max(self.do_or_die as u8 as f32) as u8, watch: NOBODY, prey: NOBODY, weave, bait_t, glance_t: 1.0, ..Pilot::default() };
    }

    /// What a hand on the stick makes of the pilot's mind: it turns quickly, never in one frame.
    pub(crate) fn pilot_think(&mut self, dt: f32) -> Input {
        let mut input = self.pilot_wish(dt);
        let thumb = self.pilot.thumb;
        if !input.evade {
            input.stick = thumb + (input.stick - thumb).clamp_len(T.thumb * dt);
        }
        self.pilot.thumb = input.stick;
        input
    }

    fn pilot_wish(&mut self, dt: f32) -> Input {
        if self.phase != Phase::Raid || self.config.skill == Skill::Idle {
            return Input::default();
        }
        let c = &CRAFT[self.config.skill as usize];
        let expert = self.config.skill == Skill::Expert;
        let steady = self.config.skill != Skill::Basher;
        let r = *self.r();
        let k = &mut self.w.pilot;
        k.tap_t -= dt;
        k.press_t -= dt;
        k.bait_t -= dt;
        k.glance_t -= dt;
        k.weave += dt * 2.1;

        if r.act == Act::Struggle {
            return self.pilot_wrestle(c, dt);
        }

        let mut input = Input::default();
        let trip = r.pos.x.max(0.0) / 5.0 + c.margin;
        let safe = self.active() == 0;
        let owed = self.do_or_die && self.tags == 0 && !self.bonus;
        let enough = self.tags >= self.pilot.want || self.tags > 3 && steady && self.danger > 0.85 && self.phantom == 0;
        self.pilot.home = self.pilot.home || enough || safe || self.breath < trip && !owed;
        let home = self.pilot.home;

        if self.awaken_now(steady) {
            input.awaken = !r.was_awaken;
        }

        let chain = self.chain_across(r.vel * T.chain_sight);
        // Watch the soonest tackle, decide once whether this one is seen, then time the dodge.
        if let Some(t) = self.incoming() {
            let d = self.p[t.from];
            if self.pilot.watch != t.from as i8 {
                let seen = in_sight(r.yaw, d.pos - r.pos);
                let caught_out = d.human && !r.set();
                let p = c.respond
                    * if caught_out {
                        0.35
                    } else if seen {
                        1.0
                    } else {
                        0.6
                    };
                let respond = self.w.rng.chance(p);
                let eta = self.w.rng.range(c.evade_eta[0], c.evade_eta[1]);
                self.pilot.watch = t.from as i8;
                self.pilot.respond = respond;
                self.pilot.evade_at = eta;
            }
            let noticed = d.act == Act::Tackle || d.act_t > c.reaction;
            if self.pilot.respond && noticed && t.eta < self.pilot.evade_at + TICK && !r.was_evade {
                input.evade = true;
                input.stick = if home { HOME } else { V2::ZERO };
                return input;
            }
        } else if chain.is_none() {
            self.pilot.watch = NOBODY;
        }

        // Joined arms in his way: he ducks or leaps through them if he sees it in time and has the legs.
        if let Some(pair) = chain {
            let new = self.pilot.watch != pair.0 as i8;
            if new {
                let respond = self.w.rng.chance(c.respond);
                self.pilot.watch = pair.0 as i8;
                self.pilot.respond = respond;
            }
            if self.pilot.respond && self.chain_across(r.vel * 0.14).is_some() && r.stamina > T.evade_stamina && !r.was_evade {
                input.evade = true;
                input.stick = r.vel.norm_or(HOME);
                return input;
            }
        }

        if r.act == Act::Feint || self.pilot.hold_for > 0.0 {
            self.pilot.hold_for -= dt;
            input.attack = self.pilot.hold_for > 0.0;
            input.stick = if home { HOME } else { v2(-0.2, 0.0) };
            if !input.attack {
                self.pilot.tap_t = 0.3;
            }
            return input;
        }

        // A man who comes out to meet him at the line is not worth a touch: he steps back and tries again.
        let crowded = self.pilot.bait_t > 0.0 && self.breath > 5.5 && self.defenders().any(|i| self.p[i].active() && (self.p[i].pos - r.pos).len() < 2.3);
        // Coming home with neither a touch nor the baulk line puts him out, so with time running short he goes for the line.
        let owes = self.owes();
        if owes && self.breath < trip + (T.court.baulk - r.pos.x).max(0.0) / T.owed_pace {
            input.stick = v2(1.0, 0.0);
            return input;
        }
        let prey = self.prey(expert);
        self.pilot.prey = prey.map_or(NOBODY, |i| i as i8);
        if home {
            input.stick = self.way_home(steady);
            let block = self.pick(HOME, 2.0, 1.1, 0);
            self.pilot.near_t = if block.is_some() { self.pilot.near_t + dt } else { 0.0 };
            if let Some(i) = block
                && self.pilot.near_t > c.reaction
                && self.pilot.tap_t <= 0.0
            {
                input.stick = (self.p[i].pos - r.pos).norm_or(HOME);
                self.tap(c);
            }
        } else if let Some(i) = prey {
            let gap = self.p[i].pos - r.pos;
            let dist = gap.len();
            let way = gap.norm_or(HOME);
            input.stick = way;
            let seen = in_sight(r.yaw, gap);
            let waiting = self.pilot.bait_t > 0.0 && self.breath > 5.5;
            if waiting {
                // He prowls the middle, swaying across the line of them, a lunge out of reach.
                let beat = self.pilot.weave;
                let spot = v2(2.3 + 0.5 * sin(beat * 0.7), 2.3 * sin(beat * 0.45));
                let shy = way * -(1.8 * ramp(dist, 3.4, 2.3));
                input.stick = ((spot - r.pos) * 0.9).clamp_len(0.62) + shy;
            }
            let reach = T.tap_range - 0.1;
            let ripe = matches!(self.p[i].act, Act::Windup | Act::Whiff | Act::Stagger);
            self.pilot.near_t = if dist < reach + 0.2 && seen { self.pilot.near_t + dt } else { 0.0 };
            if dist < reach && self.pilot.tap_t <= 0.0 && self.pilot.near_t > c.reaction * 0.6 && (!waiting || r.pos.x > 1.6 && (dist < 1.5 || ripe)) {
                self.tap(c);
                self.pilot.bait_t = self.w.rng.range(c.wait[0], c.wait[1]) * 0.8;
            } else if dist < T.feint_range && self.danger < 0.45 && self.w.rng.chance(c.feints * dt * 2.0) {
                self.pilot.hold_for = self.w.rng.range(0.32, 0.5);
            }
        } else {
            input.stick = v2(1.0, 0.0);
        }
        if expert && self.pilot.glance_t < 0.0 && self.threat != V2::ZERO && self.pilot.press_t <= 0.0 && !home {
            input.stick = self.threat * 0.5;
            if self.pilot.glance_t < -0.2 {
                self.pilot.glance_t = self.w.rng.range(0.5, 1.0);
            }
        }
        if owes && r.pos.x < 1.4 {
            input.stick.x = input.stick.x.max(0.4);
        } else if !home && r.pos.x < 1.0 {
            input.stick.x = input.stick.x.max(if crowded && r.pos.x > -0.6 { -1.0 } else { 0.25 });
        }
        let room = self.side_line() - r.pos.z.abs();
        if room < 0.45 && input.stick.z * r.pos.z > 0.0 {
            input.stick.z = 0.0;
        }
        if T.court.half_length - r.pos.x < 0.5 && input.stick.x > 0.0 {
            input.stick.x = 0.0;
        }
        input.attack = self.pilot.press_t > 0.0;
        input
    }

    fn tap(&mut self, c: &Craft) {
        self.pilot.press_t = 0.05;
        self.pilot.tap_t = self.w.rng.range(c.tap_gap[0], c.tap_gap[1]) + 0.1;
    }

    fn awaken_now(&self, steady: bool) -> bool {
        self.config.powers && self.meter[self.raiding as usize] >= 1.0 && (self.danger > 0.35 || !steady || self.breath < 8.0)
    }

    fn prey(&self, expert: bool) -> Option<usize> {
        let r = self.r();
        let mut best = None;
        let mut low = f32::MAX;
        for i in self.defenders() {
            let d = &self.p[i];
            if !d.active() || matches!(d.act, Act::Blown | Act::Down | Act::Rise) || d.touched {
                continue;
            }
            let mut cost = (d.pos - r.pos).len();
            if !in_sight(r.yaw, d.pos - r.pos) {
                cost += 1.4;
            }
            if self.pilot.prey == i as i8 {
                cost -= 0.8;
            }
            if expert {
                for j in self.defenders() {
                    if j != i && self.p[j].active() {
                        cost += 0.8 * ramp((self.p[j].pos - d.pos).len(), 3.0, 0.5);
                    }
                }
                cost -= if matches!(d.act, Act::Whiff | Act::Stagger) { 1.5 } else { 0.0 };
                cost += d.pos.x * 0.12;
            }
            if cost < low {
                low = cost;
                best = Some(i);
            }
        }
        best
    }

    fn way_home(&self, steady: bool) -> V2 {
        let r = self.r();
        let mut way = HOME;
        if steady {
            for i in self.defenders() {
                let d = &self.p[i];
                let gap = r.pos - d.pos;
                let dist = gap.len();
                if d.active() && gap.x > -0.3 && dist < 2.8 {
                    way.z += gap.z.signum() * 0.7 * ramp(dist, 2.8, 1.0);
                }
            }
            if r.pos.z.abs() > self.side_line() - 0.8 {
                way.z = -r.pos.z.signum() * 0.3;
            }
        }
        way.norm_or(HOME)
    }

    fn pilot_wrestle(&mut self, c: &Craft, dt: f32) -> Input {
        let stick = HOME;
        let awaken = self.awaken_now(false);
        self.pilot.press_t -= dt;
        if self.heave_t > 0.1 && self.heave_t >= T.heave_period + self.pilot.tap_t {
            self.pilot.tap_t = self.w.rng.range(c.beat[0], c.beat[1]);
            self.pilot.press_t = 0.05;
        }
        Input { stick, attack: self.pilot.press_t > 0.0, evade: false, awaken }
    }
}
