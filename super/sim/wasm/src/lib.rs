use super_sim::math::v2;
use super_sim::view::{self, VIEW_LEN};
use super_sim::world::{PLAYERS, SNAPSHOT_MAX, Sim};
use super_sim::{Config, Difficulty, Input, Lesson, Mode, Skill, Style};

pub struct Session {
    sim: Sim,
    inputs: [Option<Input>; PLAYERS],
    view: [f32; VIEW_LEN],
    bytes: [u8; SNAPSHOT_MAX],
}

/// `captains` holds 1 + a slot, or 0, in a byte for each side. `mats` holds a bit per slot: side 0 in the low seven, side 1 in the next seven.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn create(
    seed: u32,
    difficulty: u8,
    skill: u8,
    mode: u8,
    mats: u32,
    side: u8,
    raider_slot: u8,
    raids: u8,
    empties: u8,
    half: u16,
    captains: u32,
    style: u8,
) -> *mut Session {
    let mat = [(mats & 0x7f) as u8, (mats >> 7 & 0x7f) as u8];
    let config = Config {
        seed,
        difficulty: Difficulty::from_code(difficulty),
        skill: Skill::from_code(skill),
        mode: Mode::from_code(mode),
        mat,
        side,
        raider_slot,
        raids,
        empties,
        half,
        captain: [captains as u8, (captains >> 8) as u8],
        style: Style::from_code(style),
    };
    let mut s = Box::new(Session { sim: Sim::new(config), inputs: [None; PLAYERS], view: [0.0; VIEW_LEN], bytes: [0; SNAPSHOT_MAX] });
    view::write(&s.sim, &mut s.view);
    Box::into_raw(s)
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn teach(s: *mut Session, lesson: u8) {
    let s = unsafe { &mut *s };
    s.sim.teach(Lesson::from_code(lesson));
    view::write(&s.sim, &mut s.view);
}

/// # Safety
/// `s` came from `create` and has not been destroyed. The same holds for every function below.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn destroy(s: *mut Session) {
    if !s.is_null() {
        drop(unsafe { Box::from_raw(s) });
    }
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn control(s: *mut Session, player: usize, x: f32, z: f32, buttons: u32) {
    let s = unsafe { &mut *s };
    if let Some(slot) = s.inputs.get_mut(player) {
        *slot = Some(Input { stick: v2(x, z), touch: buttons & 1 != 0, dodge: buttons & 2 != 0, burst: buttons & 4 != 0, awaken: buttons & 8 != 0 });
    }
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn step(s: *mut Session) {
    let s = unsafe { &mut *s };
    s.sim.step(&s.inputs);
    s.inputs = [None; PLAYERS];
    view::write(&s.sim, &mut s.view);
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn seat(s: *const Session, side: u8, current: i32) -> i32 {
    unsafe { (*s).sim.best_placed(side.min(1), current as i8) as i32 }
}

/// Who would take over from `current`, or -1.
///
/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn relief(s: *const Session, side: u8, current: i32) -> i32 {
    unsafe { (*s).sim.relief(side.min(1), current as i8).unwrap_or(-1) as i32 }
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn view_at(s: *const Session) -> *const f32 {
    unsafe { (&raw const (*s).view).cast() }
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bytes_at(s: *mut Session) -> *mut u8 {
    unsafe { (&raw mut (*s).bytes).cast() }
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn save(s: *mut Session) -> usize {
    let s = unsafe { &mut *s };
    s.sim.snapshot(&mut s.bytes)
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn load(s: *mut Session, len: usize) -> bool {
    let s = unsafe { &mut *s };
    let ok = s.bytes.get(..len).is_some_and(|b| s.sim.restore(b));
    if ok {
        view::write(&s.sim, &mut s.view);
    }
    ok
}

/// # Safety
/// See `destroy`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn hash(s: *const Session) -> u32 {
    unsafe { (*s).sim.hash() }
}

#[cfg(feature = "lab")]
mod knobs {
    use super::Session;
    use super_sim::lab;

    #[unsafe(no_mangle)]
    pub extern "C" fn knob_count() -> usize {
        lab::NAMES.len()
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn knob_name_at(knob: usize) -> *const u8 {
        lab::NAMES[knob].as_ptr()
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn knob_name_length(knob: usize) -> usize {
        lab::NAMES[knob].len()
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn knob_get(knob: usize) -> f32 {
        lab::get(knob)
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn knob_set(knob: usize, value: f32) {
        lab::set(knob, value);
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn mind_length() -> usize {
        lab::MIND
    }

    /// # Safety
    /// `s` came from `create` and has not been destroyed, and `out` has room for `mind_length` numbers.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn mind(s: *const Session, out: *mut f32) {
        let m = lab::mind(unsafe { &(*s).sim });
        unsafe { out.copy_from_nonoverlapping(m.as_ptr(), m.len()) };
    }

    /// Room for `mind_length` numbers, kept for as long as the page is open.
    #[unsafe(no_mangle)]
    pub extern "C" fn mind_room() -> *mut f32 {
        Box::leak(Box::new([0.0f32; lab::MIND])).as_mut_ptr()
    }
}
