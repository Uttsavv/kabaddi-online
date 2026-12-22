use crate::math::{Rng, V2};

pub struct Writer<'a> {
    pub buf: &'a mut [u8],
    pub at: usize,
}

pub struct Reader<'a> {
    pub buf: &'a [u8],
    pub at: usize,
}

impl Writer<'_> {
    fn bytes(&mut self, b: &[u8]) {
        if let Some(to) = self.buf.get_mut(self.at..self.at + b.len()) {
            to.copy_from_slice(b);
        }
        self.at += b.len();
    }
}

impl Reader<'_> {
    fn bytes<const N: usize>(&mut self) -> [u8; N] {
        let mut out = [0; N];
        if let Some(from) = self.buf.get(self.at..self.at + N) {
            out.copy_from_slice(from);
        }
        self.at += N;
        out
    }
}

pub trait Wire: Sized {
    fn put(&self, w: &mut Writer);
    fn get(r: &mut Reader) -> Self;
}

macro_rules! number {
    ($($t:ty),*) => {$(
        impl Wire for $t {
            fn put(&self, w: &mut Writer) { w.bytes(&self.to_le_bytes()); }
            fn get(r: &mut Reader) -> Self { <$t>::from_le_bytes(r.bytes()) }
        }
    )*};
}
number!(u8, i8, u16, u32, f32);

impl Wire for bool {
    fn put(&self, w: &mut Writer) {
        w.bytes(&[*self as u8]);
    }
    fn get(r: &mut Reader) -> Self {
        r.bytes::<1>()[0] != 0
    }
}
impl Wire for V2 {
    fn put(&self, w: &mut Writer) {
        self.x.put(w);
        self.z.put(w);
    }
    fn get(r: &mut Reader) -> Self {
        V2 { x: f32::get(r), z: f32::get(r) }
    }
}
impl Wire for Rng {
    fn put(&self, w: &mut Writer) {
        self.state.put(w);
    }
    fn get(r: &mut Reader) -> Self {
        Rng { state: u32::get(r) }
    }
}
impl<T: Wire, const N: usize> Wire for [T; N] {
    fn put(&self, w: &mut Writer) {
        for x in self {
            x.put(w);
        }
    }
    fn get(r: &mut Reader) -> Self {
        core::array::from_fn(|_| T::get(r))
    }
}

/// Declares a struct whose every field is in the snapshot, so none can be forgotten.
macro_rules! wire {
    ($(pub struct $n:ident { $($(#[$m:meta])* pub $f:ident: $t:ty,)* })*) => {$(
        #[derive(Clone, Copy, Debug, Default)]
        pub struct $n { $($(#[$m])* pub $f: $t,)* }
        impl $crate::wire::Wire for $n {
            fn put(&self, w: &mut $crate::wire::Writer) { $($crate::wire::Wire::put(&self.$f, w);)* }
            fn get(r: &mut $crate::wire::Reader) -> Self { $n { $($f: <$t as $crate::wire::Wire>::get(r),)* } }
        }
    )*};
}
pub(crate) use wire;

/// Declares an enum with its contract names, in contract order.
macro_rules! codes {
    ($(pub enum $n:ident { $first:ident = $fs:literal $(, $v:ident = $s:literal)* $(,)? })*) => {$(
        #[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
        #[repr(u8)]
        pub enum $n { #[default] $first $(, $v)* }
        impl $n {
            pub const ALL: &'static [$n] = &[$n::$first $(, $n::$v)*];
            pub const NAMES: &'static [&'static str] = &[$fs $(, $s)*];
            pub fn name(self) -> &'static str { Self::NAMES[self as usize] }
            pub fn from_code(c: u8) -> $n { Self::ALL.get(c as usize).copied().unwrap_or_default() }
        }
        impl $crate::wire::Wire for $n {
            fn put(&self, w: &mut $crate::wire::Writer) { $crate::wire::Wire::put(&(*self as u8), w); }
            fn get(r: &mut $crate::wire::Reader) -> Self { Self::from_code(<u8 as $crate::wire::Wire>::get(r)) }
        }
    )*};
}
pub(crate) use codes;

pub fn checksum(b: &[u8]) -> u32 {
    b.iter().fold(0x811c_9dc5, |h, &x| (h ^ x as u32).wrapping_mul(0x0100_0193))
}
