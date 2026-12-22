//! The wire format. One function walks the match, and the same walk both writes and reads, so the two ends cannot drift.
//! A snapshot is everything needed to carry on playing except the robots' minds and the random seed, which stay on the server.
use crate::math::V;
use crate::state::*;

pub trait Wire {
    fn u8(&mut self, v: &mut u8);
    fn u16(&mut self, v: &mut u16) {
        let [mut a, mut b] = v.to_le_bytes();
        self.u8(&mut a);
        self.u8(&mut b);
        *v = u16::from_le_bytes([a, b]);
    }
    fn u32(&mut self, v: &mut u32) {
        let mut b = v.to_le_bytes();
        for x in &mut b {
            self.u8(x);
        }
        *v = u32::from_le_bytes(b);
    }
    fn i8(&mut self, v: &mut i8) {
        let mut b = *v as u8;
        self.u8(&mut b);
        *v = b as i8;
    }
    fn bool(&mut self, v: &mut bool) {
        let mut b = u8::from(*v);
        self.u8(&mut b);
        *v = b != 0;
    }
    /// Fixed point: `scale` steps to the unit, 16 bits.
    fn fix(&mut self, v: &mut f32, scale: f32) {
        let mut q = (*v * scale).round().clamp(-32768.0, 32767.0) as i16 as u16;
        self.u16(&mut q);
        *v = f32::from(q as i16) / scale;
    }
    fn v(&mut self, v: &mut V, scale: f32) {
        self.fix(&mut v.x, scale);
        self.fix(&mut v.z, scale);
    }
    /// Short times and small ratios in a byte.
    fn small(&mut self, v: &mut f32, scale: f32) {
        let mut q = (*v * scale).round().clamp(0.0, 255.0) as u8;
        self.u8(&mut q);
        *v = f32::from(q) / scale;
    }
}

pub struct Writer(pub Vec<u8>);
impl Wire for Writer {
    fn u8(&mut self, v: &mut u8) {
        self.0.push(*v);
    }
}
/// Reads zeros past the end and remembers that it did, so a short or hostile packet can never panic.
pub struct Reader<'a> {
    pub data: &'a [u8],
    pub at: usize,
    pub short: bool,
}
impl<'a> Reader<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Reader { data, at: 0, short: false }
    }
    pub fn done(&self) -> bool {
        !self.short && self.at == self.data.len()
    }
}
impl Wire for Reader<'_> {
    fn u8(&mut self, v: &mut u8) {
        *v = self.data.get(self.at).copied().unwrap_or_else(|| {
            self.short = true;
            0
        });
        self.at += 1;
    }
}

macro_rules! tag {
    ($w:expr, $v:expr, $t:ident) => {{
        let mut b = $v as u8;
        $w.u8(&mut b);
        $v = $t::from_u8(b);
    }};
}

pub fn input(w: &mut impl Wire, i: &mut Input) {
    w.small_signed(&mut i.stick.x);
    w.small_signed(&mut i.stick.z);
    w.u8(&mut i.press);
    w.i8(&mut i.aim);
}
trait Signed: Wire {
    fn small_signed(&mut self, v: &mut f32) {
        let mut b = (*v * 100.0).round().clamp(-100.0, 100.0) as i8;
        self.i8(&mut b);
        *v = f32::from(b.clamp(-100, 100)) / 100.0;
    }
}
impl<T: Wire> Signed for T {}

fn player(w: &mut impl Wire, p: &mut Player) {
    w.v(&mut p.pos, 2000.0);
    w.v(&mut p.vel, 1500.0);
    w.fix(&mut p.yaw, 10000.0);
    tag!(w, p.st, St);
    tag!(w, p.kind, Kind);
    w.fix(&mut p.t, 1000.0);
    p.t = if p.t < 0.0 { 32.0 } else { p.t };
    w.i8(&mut p.target);
    w.small_signed(&mut p.dir.x);
    w.small_signed(&mut p.dir.z);
    w.small(&mut p.wind, 150.0);
    w.small(&mut p.cool, 150.0);
    w.small(&mut p.boost, 150.0);
    w.small(&mut p.call, 100.0);
    w.small(&mut p.grip, 200.0);
    w.fix(&mut p.ang, 10000.0);
    // Four small facts in one byte.
    let mut b = p.hit | u8::from(p.out) << 2 | u8::from(p.touched) << 3 | p.form << 4;
    w.u8(&mut b);
    (p.hit, p.out, p.touched, p.form) = (b & 3, b & 4 != 0, b & 8 != 0, b >> 4);
    let mut order = p.order.min(255) as u8;
    w.u8(&mut order);
    p.order = u32::from(order);
    w.i8(&mut p.seat);
    w.small_signed(&mut p.input.stick.x);
    w.small_signed(&mut p.input.stick.z);
}
fn event(w: &mut impl Wire, e: &mut Event) {
    w.u16(&mut e.id);
    tag!(w, e.kind, Ev);
    w.i8(&mut e.p);
    w.i8(&mut e.q);
    tag!(w, e.k, Kind);
    w.u8(&mut e.n);
    w.v(&mut e.at, 1000.0);
}
fn outcome(w: &mut impl Wire, r: &mut Outcome) {
    tag!(w, r.how, How);
    tag!(w, r.big, Big);
    w.i8(&mut r.team);
    w.u8(&mut r.pts[0]);
    w.u8(&mut r.pts[1]);
    w.u8(&mut r.touches);
    w.bool(&mut r.bonus);
    w.i8(&mut r.star);
    w.i8(&mut r.loser);
    w.bool(&mut r.dragged);
    w.i8(&mut r.all_out);
}
/// Lists carry their length. A reader never allocates more than `max`, whatever the packet claims.
fn list<W: Wire, T: Default>(w: &mut W, v: &mut Vec<T>, max: usize, mut each: impl FnMut(&mut W, &mut T)) {
    let mut n = v.len().min(max) as u8;
    w.u8(&mut n);
    let n = (n as usize).min(max);
    v.resize_with(n, T::default);
    for x in v {
        each(w, x);
    }
}

pub fn snapshot(w: &mut impl Wire, m: &mut Match) {
    w.u32(&mut m.tick);
    tag!(w, m.phase, Phase);
    w.fix(&mut m.pt, 500.0);
    for v in [&mut m.half, &mut m.raid, &mut m.att, &mut m.start_def, &mut m.golden] {
        w.u8(v);
    }
    for v in m.score.iter_mut().chain(&mut m.empty).chain(&mut m.turn) {
        w.u8(v);
    }
    w.i8(&mut m.raider);
    w.fix(&mut m.left, 500.0);
    for v in [&mut m.baulk, &mut m.bonus, &mut m.lobby, &mut m.do_or_die] {
        w.bool(v);
    }
    list(w, &mut m.touches, 7, |w, id| {
        w.u8(id);
        *id = (*id).min(13);
    });
    w.fix(&mut m.tug, 10000.0);
    w.fix(&mut m.hold_t, 1000.0);
    w.small(&mut m.slow, 100.0);
    w.fix(&mut m.slow_t, 1000.0);
    w.small(&mut m.call_cool[0], 40.0);
    w.small(&mut m.call_cool[1], 40.0);
    w.small(&mut m.chant, 200.0);
    w.i8(&mut m.winner);
    outcome(w, &mut m.res);
    for s in &mut m.stats {
        for v in [&mut s.touch, &mut s.bonus, &mut s.tackle, &mut s.super_raid, &mut s.super_tackle, &mut s.all_out, &mut s.raids, &mut s.success] {
            w.u8(v);
        }
    }
    for p in &mut m.players {
        player(w, p);
    }
    list(w, &mut m.events, EVENTS, event);
    w.u16(&mut m.event_id);
}

pub fn config(w: &mut impl Wire, c: &mut Config) {
    w.u32(&mut c.seed);
    w.u8(&mut c.per_half);
    w.fix(&mut c.raid_time, 500.0);
    w.u8(&mut c.target);
    w.bool(&mut c.golden);
    tag!(w, c.drill, Drill);
    w.u8(&mut c.first);
    for i in 0..2 {
        w.u8(&mut c.level[i]);
        w.u8(&mut c.on[i]);
        c.level[i] = c.level[i].min(4);
        c.on[i] = c.on[i].clamp(1, 7);
    }
    for s in &mut c.stats {
        for v in [&mut s.spd, &mut s.str, &mut s.rch, &mut s.agi, &mut s.tkl] {
            w.u8(v);
            *v = (*v).clamp(40, 99);
        }
    }
    c.first &= 1;
    c.per_half = c.per_half.clamp(1, 20);
    c.raid_time = c.raid_time.clamp(10.0, 60.0);
}

pub fn encode(m: &Match) -> Vec<u8> {
    let mut w = Writer(Vec::with_capacity(700));
    snapshot(&mut w, &mut m.clone());
    w.0
}
/// Applies a snapshot. A malformed one leaves the match as it was.
pub fn decode(m: &mut Match, data: &[u8]) -> bool {
    let mut next = m.clone();
    let mut r = Reader::new(data);
    snapshot(&mut r, &mut next);
    let ok = r.done() && sound(&next);
    if ok {
        *m = next;
    }
    ok
}

/// Everything `step` relies on. Checked once here so play never has to doubt the state it is given.
fn sound(m: &Match) -> bool {
    let id = |v: i8| (-1..14).contains(&v);
    let raiding = matches!(m.phase, Phase::Raid | Phase::Set | Phase::Result);
    m.att < 2
        && id(m.raider)
        && (!raiding || m.raider().is_some_and(|r| r.team == m.att))
        && (0..2).all(|team| m.count(team) > 0)
        && id(m.res.star)
        && id(m.res.loser)
        && m.players.iter().all(|p| id(p.target) && id(p.seat))
        && m.touches.iter().all(|&t| t < 14)
}
