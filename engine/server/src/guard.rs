//! Keeps play honest. Nobody can move faster or press quicker than the rules allow, because inputs wait in line for the
//! server's clock. What is left to watch for is a program playing in a person's place.
use kabaddi_sim::{Input, Match, btn, codec};
use std::collections::VecDeque;
use std::time::Instant;

/// Inputs waiting for their tick. A longer line is trimmed, so saving up inputs only ever loses them.
const LINE: usize = 12;
const EASY: usize = 5;

#[derive(Default)]
pub struct Line {
    waiting: VecDeque<(u16, Input)>,
    last: Input,
    newest: Option<u16>,
    pub done: u16,
}
fn after(a: u16, b: u16) -> bool {
    a != b && a.wrapping_sub(b) < 0x8000
}
impl Line {
    /// A packet is a first number and up to twelve inputs, one per tick. Repeats and old ones are skipped.
    pub fn take(&mut self, packet: &[u8]) -> bool {
        let Some((head, body)) = packet.split_first_chunk::<2>() else { return false };
        if body.is_empty() || !body.len().is_multiple_of(4) || body.len() > LINE * 4 {
            return false;
        }
        let first = u16::from_le_bytes(*head);
        for (i, raw) in body.chunks_exact(4).enumerate() {
            let n = first.wrapping_add(i as u16);
            if self.newest.is_none_or(|m| after(n, m)) {
                let mut input = Input::default();
                codec::input(&mut codec::Reader::new(raw), &mut input);
                self.newest = Some(n);
                self.waiting.push_back((n, input));
            }
        }
        while self.waiting.len() > LINE {
            self.skip();
        }
        true
    }
    fn skip(&mut self) {
        if let Some((n, i)) = self.waiting.pop_front() {
            self.done = n;
            self.last = Input { press: self.last.press | i.press, ..i };
        }
    }
    /// The input for this tick. When nothing has come he keeps running the way he was.
    pub fn next(&mut self) -> Input {
        if self.waiting.len() > EASY {
            self.skip();
        }
        let held = core::mem::take(&mut self.last.press);
        if let Some((n, i)) = self.waiting.pop_front() {
            self.done = n;
            self.last = i;
        }
        let now = Input { press: self.last.press | held, ..self.last };
        self.last.press = 0;
        now
    }
    pub fn idle(&mut self) {
        *self = Line { done: self.done, newest: self.newest, last: Input { aim: -1, ..Default::default() }, ..Default::default() };
    }
}

/// How soon after a tackle starts this person dodges. Eyes and thumbs need about a fifth of a second. A program does not.
#[derive(Default)]
pub struct Reflexes {
    /// Who is coming, since when, and whether this person has answered him yet.
    seen: Option<(usize, u32, bool)>,
    times: VecDeque<u32>,
}
const SAMPLES: usize = 12;
const INHUMAN: u32 = 7;
impl Reflexes {
    pub fn watch(&mut self, m: &Match, press: u8) {
        match m.threat() {
            Some(t) if self.seen.map(|s| s.0) != Some(t.by) => self.seen = Some((t.by, m.tick, false)),
            None => self.seen = None,
            _ => {}
        }
        if let (Some((_, since, answered @ false)), true) = (&mut self.seen, press & btn::C != 0) {
            *answered = true;
            self.times.push_back(m.tick - *since);
            if self.times.len() > SAMPLES {
                self.times.pop_front();
            }
        }
    }
    pub fn machine(&self) -> bool {
        let mut t: Vec<u32> = self.times.iter().copied().collect();
        t.sort_unstable();
        t.len() == SAMPLES && t[SAMPLES / 2] < INHUMAN && t[SAMPLES - 2] - t[1] < 4
    }
}

/// A bucket that refills with time. Each message spends one.
pub struct Rate {
    left: f32,
    at: Instant,
    per_second: f32,
    most: f32,
}
impl Rate {
    pub fn new(per_second: f32, most: f32) -> Rate {
        Rate { left: most, at: Instant::now(), per_second, most }
    }
    pub fn ok(&mut self) -> bool {
        let now = Instant::now();
        self.left = (self.left + now.duration_since(self.at).as_secs_f32() * self.per_second).min(self.most);
        self.at = now;
        self.left >= 1.0 && {
            self.left -= 1.0;
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn packet(first: u16, n: usize, press: u8) -> Vec<u8> {
        let mut b = first.to_le_bytes().to_vec();
        for _ in 0..n {
            b.extend([100, 0, press, 255]);
        }
        b
    }
    #[test]
    fn repeats_are_played_once() {
        let mut l = Line::default();
        assert!(l.take(&packet(1, 3, 1)) && l.take(&packet(1, 4, 1)));
        let pressed = (0..10).filter(|_| l.next().press != 0).count();
        assert_eq!((pressed, l.done), (4, 4));
    }
    #[test]
    fn a_flood_gains_nothing() {
        let mut l = Line::default();
        for n in 0..500u16 {
            l.take(&packet(n * 12, 12, 0));
        }
        assert!(l.waiting.len() <= LINE);
    }
    #[test]
    fn numbers_wrap_around() {
        let mut l = Line::default();
        l.take(&packet(65_534, 5, 0));
        for _ in 0..5 {
            l.next();
        }
        assert_eq!(l.done, 2);
    }
    #[test]
    fn broken_packets_are_refused() {
        let mut l = Line::default();
        for p in [&[][..], &[1], &[1, 0], &[1, 0, 9, 9, 9], &[0; 2 + 13 * 4]] {
            assert!(!l.take(p));
        }
    }
    #[test]
    fn the_rate_runs_out() {
        let mut r = Rate::new(1.0, 3.0);
        assert_eq!((0..10).filter(|_| r.ok()).count(), 3);
    }
}
