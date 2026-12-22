//! A bucket that refills with time. Each use spends one.
use std::time::Instant;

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
        self.ok_at(Instant::now())
    }
    fn ok_at(&mut self, now: Instant) -> bool {
        self.left = (self.left + now.duration_since(self.at).as_secs_f32() * self.per_second).min(self.most);
        self.at = now;
        let ok = self.left >= 1.0;
        if ok {
            self.left -= 1.0;
        }
        ok
    }
    /// Nothing has been spent lately, so it can be forgotten.
    pub fn full(&self) -> bool {
        self.left + self.at.elapsed().as_secs_f32() * self.per_second >= self.most
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn runs_out_and_refills() {
        let mut r = Rate::new(2.0, 3.0);
        let now = Instant::now();
        assert_eq!((0..10).filter(|_| r.ok_at(now)).count(), 3);
        assert_eq!((0..10).filter(|_| r.ok_at(now + Duration::from_secs(1))).count(), 2);
    }
}
