//! Looks for play no thumb could manage. What it finds is only written down for a person to judge.
use std::collections::VecDeque;
use std::fmt;

const KEPT: usize = 32;
const ENOUGH: usize = 16;
/// Ticks from the tell to the press, as the server sees them. The network can only make a person look slower.
const INHUMAN: u32 = 7;
const REGULAR: u32 = 2;
/// Presses later than this answer something else.
const LAPSED: u32 = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum What {
    /// Dodges a tackle as soon as it is shown.
    Dodge,
    /// Goes for a man in the first moment it can work.
    Touch,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Signal {
    pub what: What,
    pub count: u8,
    pub median: u8,
    pub spread: u8,
}

impl fmt::Display for Signal {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let ms = |ticks: u8| ticks as u32 * 1000 / 60;
        write!(f, "{:?} answered in {} ms, half of {} within {} ms", self.what, ms(self.median), self.count, ms(self.spread))
    }
}

pub struct Reflex {
    what: What,
    shown: Option<u32>,
    times: VecDeque<u32>,
    since: usize,
}

impl Reflex {
    pub fn new(what: What) -> Reflex {
        Reflex { what, shown: None, times: VecDeque::new(), since: 0 }
    }
    pub fn show(&mut self, tick: u32) {
        self.shown.get_or_insert(tick);
    }
    pub fn hide(&mut self) {
        self.shown = None;
    }
    /// A press. Says so when the last ones together are beyond a person, and then not again until as many new ones have come.
    pub fn press(&mut self, tick: u32) -> Option<Signal> {
        let took = tick.saturating_sub(self.shown.take()?);
        if took > LAPSED {
            return None;
        }
        self.times.push_back(took);
        if self.times.len() > KEPT {
            self.times.pop_front();
        }
        self.since += 1;
        let mut t: Vec<u32> = self.times.iter().copied().collect();
        t.sort_unstable();
        let (n, at) = (t.len(), |q: usize| t[t.len() * q / 4]);
        if self.since < ENOUGH || at(2) > INHUMAN || at(3) - at(1) > REGULAR {
            return None;
        }
        self.since = 0;
        Some(Signal { what: self.what, count: n as u8, median: at(2) as u8, spread: (at(3) - at(1)) as u8 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(took: impl Fn(u32) -> u32) -> usize {
        let mut r = Reflex::new(What::Dodge);
        (0..64u32)
            .filter(|&i| {
                r.show(i * 200);
                r.press(i * 200 + took(i)).is_some()
            })
            .count()
    }

    #[test]
    fn a_program_is_noticed_and_a_person_is_not() {
        assert_eq!(play(|i| 3 + i % 2), 4);
        assert_eq!(play(|i| 13 + i * 7 % 9), 0);
        // Somebody who only hammers the button is quick by luck, and never regular.
        assert_eq!(play(|i| i * 5 % 7), 0);
    }
}
