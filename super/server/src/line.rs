//! One person's inputs waiting for their tick. Each number is the tick it is for, so nobody gets more than one a tick, whatever arrives and when.
use crate::talk::{DODGE, Move, Moves, TOUCH};

const AHEAD: usize = 64;
/// Ticks a silent person keeps running the way he was.
const COAST: u16 = 30;

pub struct Line {
    waiting: [(u32, Move); AHEAD],
    last: Move,
    /// Presses that came too late for their own tick.
    late: u8,
    newest: u32,
    silent: u16,
}

impl Default for Line {
    fn default() -> Self {
        Line { waiting: [(0, Move::default()); AHEAD], last: Move::default(), late: 0, newest: 0, silent: 0 }
    }
}

impl Line {
    /// `next` is the tick about to be played.
    pub fn take(&mut self, moves: &Moves, next: u32) {
        for (i, &m) in moves.list().iter().enumerate() {
            let Some(n) = moves.first.checked_add(i as u32).filter(|&n| n < next.saturating_add(AHEAD as u32)) else { return };
            if n >= next {
                self.waiting[n as usize % AHEAD] = (n, m);
            } else if n > self.newest {
                self.late |= m.buttons & !self.last.buttons & (TOUCH | DODGE);
                self.last = m;
            }
            self.newest = self.newest.max(n);
        }
    }

    pub fn play(&mut self, tick: u32) -> Move {
        let (n, m) = self.waiting[tick as usize % AHEAD];
        if n == tick {
            self.last = m;
            self.silent = 0;
        } else {
            self.silent = self.silent.saturating_add(1);
            if self.silent > COAST {
                self.last = Move::default();
            }
        }
        Move { buttons: self.last.buttons | std::mem::take(&mut self.late), ..self.last }
    }

    /// Ticks the newest input is ahead of the one just played. Below zero it came too late.
    pub fn margin(&self, played: u32) -> i8 {
        (self.newest as i64 - played as i64).clamp(-100, 100) as i8
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RUN: Move = Move { x: 100, z: 0, buttons: 0 };
    const TAP: Move = Move { x: 100, z: 0, buttons: TOUCH };

    #[test]
    fn each_input_is_played_on_its_own_tick_once() {
        let mut l = Line::default();
        l.take(&Moves::new(3, &[RUN, TAP, RUN]), 1);
        l.take(&Moves::new(3, &[RUN, TAP, RUN]), 1);
        let got: Vec<_> = (1..7).map(|t| l.play(t)).collect();
        assert_eq!(got, [Move::default(), Move::default(), RUN, TAP, RUN, RUN]);
        assert_eq!(l.margin(6), -1);
    }

    #[test]
    fn a_late_press_still_counts_once() {
        let mut l = Line::default();
        l.take(&Moves::new(1, &[RUN]), 1);
        (1..5).for_each(|t| _ = l.play(t));
        l.take(&Moves::new(2, &[TAP, RUN]), 5);
        assert_eq!([l.play(5), l.play(6)], [TAP, RUN]);
    }

    #[test]
    fn a_flood_gains_nothing() {
        let mut l = Line::default();
        for first in [0, 1, 5, 60, 64, 65, 1 << 20, u32::MAX - 3, u32::MAX] {
            l.take(&Moves::new(first, &[TAP; 16]), 5);
        }
        assert!(l.newest < 5 + AHEAD as u32);
    }

    #[test]
    fn silence_ends_in_standing_still() {
        let mut l = Line::default();
        l.take(&Moves::new(1, &[RUN]), 1);
        let ran = (1..100).filter(|&t| l.play(t) == RUN).count();
        assert_eq!(ran, 1 + COAST as usize);
    }
}
