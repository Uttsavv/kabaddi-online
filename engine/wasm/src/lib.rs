//! The engine for the browser: a few plain functions over one shared byte buffer. No generated glue to ship.
use kabaddi_sim::{codec, view, *};
use std::cell::RefCell;

struct Slot {
    m: Match,
    inputs: [Input; SEATS],
    view: Vec<f32>,
}
struct World {
    slots: Vec<Option<Slot>>,
    io: Vec<u8>,
}
thread_local! {
    static W: RefCell<World> = const { RefCell::new(World { slots: Vec::new(), io: Vec::new() }) };
}
fn with<T: Default>(id: usize, f: impl FnOnce(&mut Slot) -> T) -> T {
    W.with_borrow_mut(|w| w.slots.get_mut(id).and_then(Option::as_mut).map(f).unwrap_or_default())
}
fn read_seats(r: &mut codec::Reader) -> Vec<Seat> {
    use codec::Wire;
    let mut n = 0;
    r.u8(&mut n);
    (0..n.min(SEATS as u8))
        .map(|_| {
            let (mut id, mut team, mut slot) = (0, 0, 0);
            r.u8(&mut id);
            r.u8(&mut team);
            r.u8(&mut slot);
            Seat { id: id.min(13), team: team & 1, slot: slot.min(6) }
        })
        .collect()
}

/// Room for `n` bytes going in or out. Returns where it is.
#[unsafe(no_mangle)]
pub extern "C" fn io(n: usize) -> *const u8 {
    W.with_borrow_mut(|w| {
        w.io.resize(n, 0);
        w.io.as_ptr()
    })
}
/// Reads a config and seats from the buffer and starts a match. Returns its handle.
#[unsafe(no_mangle)]
pub extern "C" fn create() -> usize {
    W.with_borrow_mut(|w| {
        let mut r = codec::Reader::new(&w.io);
        let mut cfg = Config::default();
        codec::config(&mut r, &mut cfg);
        let seats = read_seats(&mut r);
        let slot = Slot { m: Match::new(cfg, &seats), inputs: [Input { aim: -1, ..Default::default() }; SEATS], view: Vec::new() };
        let at = w.slots.iter().position(Option::is_none).unwrap_or_else(|| {
            w.slots.push(None);
            w.slots.len() - 1
        });
        w.slots[at] = Some(slot);
        at
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn end_match(id: usize) {
    W.with_borrow_mut(|w| {
        if let Some(s) = w.slots.get_mut(id) {
            *s = None;
        }
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn seats(id: usize) {
    let seats = W.with_borrow(|w| read_seats(&mut codec::Reader::new(&w.io)));
    with(id, |s| s.m.set_seats(&seats));
}
/// The stick holds until it changes. A press counts once, on the next step.
#[unsafe(no_mangle)]
pub extern "C" fn input(id: usize, seat: usize, x: f32, z: f32, press: u8, aim: i8) {
    with(id, |s| {
        if let Some(i) = s.inputs.get_mut(seat) {
            let ok = x.is_finite() && z.is_finite();
            *i = Input { stick: if ok { V::new(x, z).capped(1.0) } else { V::default() }, press: i.press | press, aim };
        }
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn step(id: usize, robots: bool) {
    with(id, |s| {
        s.m.step(&s.inputs, robots);
        for i in &mut s.inputs {
            i.press = 0;
        }
    });
}
#[unsafe(no_mangle)]
pub extern "C" fn view(id: usize) -> *const f32 {
    W.with_borrow_mut(|w| {
        w.slots.get_mut(id).and_then(Option::as_mut).map_or(std::ptr::null(), |s| {
            view::fill(&s.m, &mut s.view);
            s.view.as_ptr()
        })
    })
}
/// Writes a snapshot to the buffer and returns its length.
#[unsafe(no_mangle)]
pub extern "C" fn save(id: usize) -> usize {
    let bytes = with(id, |s| codec::encode(&s.m));
    W.with_borrow_mut(|w| {
        w.io = bytes;
        w.io.len()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn load(id: usize) -> bool {
    let bytes = W.with_borrow(|w| w.io.clone());
    with(id, |s| codec::decode(&mut s.m, &bytes))
}
#[unsafe(no_mangle)]
pub extern "C" fn schema() -> usize {
    W.with_borrow_mut(|w| {
        w.io = view::schema().into_bytes();
        w.io.len()
    })
}
