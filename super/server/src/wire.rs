//! Bits for frames, bytes for everything else. Reading never trusts a length.

#[derive(Default)]
pub struct Bits {
    pub out: Vec<u8>,
    held: u64,
    count: u32,
}

/// Payload sizes of a changed number, smallest first.
pub const SIZES: [u32; 4] = [3, 6, 10, 32];

fn zigzag(v: i32) -> u32 {
    (v.wrapping_shl(1) ^ (v >> 31)) as u32
}
fn unzigzag(z: u32) -> i32 {
    (z >> 1) as i32 ^ -((z & 1) as i32)
}

impl Bits {
    /// Goes on after whole bytes.
    pub fn after(out: Vec<u8>) -> Bits {
        Bits { out, ..Bits::default() }
    }
    pub fn put(&mut self, v: u32, bits: u32) {
        self.held |= (v as u64) << self.count;
        self.count += bits;
        while self.count >= 8 {
            self.out.push(self.held as u8);
            self.held >>= 8;
            self.count -= 8;
        }
    }
    pub fn flag(&mut self, on: bool) {
        self.put(on as u32, 1);
    }
    pub fn number(&mut self, v: i32) {
        let z = zigzag(v);
        let k = SIZES.iter().position(|&b| b == 32 || z < 1 << b).unwrap_or(3);
        self.put(k as u32, 2);
        self.put(z, SIZES[k]);
    }
    /// Pads to a whole byte.
    pub fn close(&mut self) {
        if self.count > 0 {
            self.put(0, 8 - self.count);
        }
    }
}

pub struct Unbits<'a> {
    from: &'a [u8],
    at: usize,
}

impl<'a> Unbits<'a> {
    pub fn new(from: &'a [u8]) -> Self {
        Unbits { from, at: 0 }
    }
    pub fn get(&mut self, bits: u32) -> Option<u32> {
        let mut v = 0u64;
        let mut got = 0;
        while got < bits {
            let byte = *self.from.get(self.at / 8)? as u64;
            let skip = (self.at % 8) as u32;
            let take = (8 - skip).min(bits - got);
            v |= (byte >> skip & ((1 << take) - 1)) << got;
            got += take;
            self.at += take as usize;
        }
        Some(v as u32)
    }
    pub fn flag(&mut self) -> Option<bool> {
        Some(self.get(1)? == 1)
    }
    pub fn number(&mut self) -> Option<i32> {
        let k = self.get(2)? as usize;
        Some(unzigzag(self.get(SIZES[k])?))
    }
    pub fn close(&mut self) {
        self.at = self.at.next_multiple_of(8);
    }
}

pub struct Bytes<'a>(pub &'a [u8]);

impl<'a> Bytes<'a> {
    pub fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let (head, rest) = self.0.split_at_checked(n)?;
        self.0 = rest;
        Some(head)
    }
    pub fn array<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
}

/// A value inside a message, with the name of its TypeScript reader.
pub trait Talk: Sized {
    fn ts() -> String;
    fn put(&self, o: &mut Vec<u8>);
    fn get(r: &mut Bytes) -> Option<Self>;
}

macro_rules! numbers {
    ($($t:ident)*) => {$(
        impl Talk for $t {
            fn ts() -> String { concat!("'", stringify!($t), "'").into() }
            fn put(&self, o: &mut Vec<u8>) { o.extend(self.to_le_bytes()); }
            fn get(r: &mut Bytes) -> Option<Self> { Some(<$t>::from_le_bytes(r.array()?)) }
        }
    )*};
}
numbers!(u8 u32);

impl Talk for bool {
    fn ts() -> String {
        "'flag'".into()
    }
    fn put(&self, o: &mut Vec<u8>) {
        o.push(*self as u8);
    }
    fn get(r: &mut Bytes) -> Option<Self> {
        match r.array()? {
            [0] => Some(false),
            [1] => Some(true),
            _ => None,
        }
    }
}

impl Talk for String {
    fn ts() -> String {
        "'text'".into()
    }
    fn put(&self, o: &mut Vec<u8>) {
        let b = &self.as_bytes()[..self.floor_char_boundary(255)];
        o.push(b.len() as u8);
        o.extend(b);
    }
    fn get(r: &mut Bytes) -> Option<Self> {
        let n = u8::get(r)? as usize;
        String::from_utf8(r.take(n)?.to_vec()).ok()
    }
}

impl<T: Talk> Talk for Vec<T> {
    fn ts() -> String {
        format!("[{}]", T::ts())
    }
    fn put(&self, o: &mut Vec<u8>) {
        o.push(self.len().min(255) as u8);
        self.iter().take(255).for_each(|x| x.put(o));
    }
    fn get(r: &mut Bytes) -> Option<Self> {
        (0..u8::get(r)?).map(|_| T::get(r)).collect()
    }
}

/// Declares a struct that can stand inside a message.
macro_rules! record {
    ($(pub struct $n:ident { $(pub $f:ident: $t:ty,)* })*) => {$(
        #[derive(Clone, Debug, PartialEq)]
        pub struct $n { $(pub $f: $t,)* }
        impl $crate::wire::Talk for $n {
            fn ts() -> String {
                let fields: Vec<String> = vec![$(format!("{}: {}", stringify!($f), <$t as $crate::wire::Talk>::ts())),*];
                format!("{{ {} }}", fields.join(", "))
            }
            fn put(&self, o: &mut Vec<u8>) { $($crate::wire::Talk::put(&self.$f, o);)* }
            fn get(r: &mut $crate::wire::Bytes) -> Option<Self> { Some($n { $($f: $crate::wire::Talk::get(r)?,)* }) }
        }
    )*};
}
pub(crate) use record;

/// Declares every message one way, each a number and its fields.
macro_rules! messages {
    ($(#[$m:meta])* pub enum $n:ident { $($v:ident = $id:literal { $($f:ident: $t:ty),* $(,)? },)* }) => {
        $(#[$m])*
        #[derive(Clone, Debug, PartialEq)]
        pub enum $n { $($v { $($f: $t),* },)* }
        impl $n {
            pub fn encode(&self) -> Vec<u8> {
                let mut o = Vec::new();
                match self { $($n::$v { $($f),* } => { o.push($id); $($crate::wire::Talk::put($f, &mut o);)* })* }
                o
            }
            /// `None` for anything that is not exactly one message.
            pub fn decode(b: &[u8]) -> Option<$n> {
                let mut r = $crate::wire::Bytes(b);
                let m = match <u8 as $crate::wire::Talk>::get(&mut r)? {
                    $($id => $n::$v { $($f: $crate::wire::Talk::get(&mut r)?),* },)*
                    _ => return None,
                };
                r.0.is_empty().then_some(m)
            }
            pub fn ts() -> String {
                let all: Vec<String> = vec![$({
                    #[allow(unused_mut)]
                    let mut fields: Vec<String> = Vec::new();
                    $(fields.push(format!("{}: {}", stringify!($f), <$t as $crate::wire::Talk>::ts()));)*
                    format!("  {}: [{}, {{ {} }}],", stringify!($v).to_lowercase(), $id, fields.join(", ")).replace("{  }", "{}")
                }),*];
                all.join("\n")
            }
        }
    };
}
pub(crate) use messages;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bits_come_back() {
        let mut b = Bits::default();
        let odd = [0, 1, -1, 3, -4, 31, -32, 511, -512, 512, i32::MAX, i32::MIN];
        for v in odd {
            b.flag(v & 1 == 0);
            b.number(v);
        }
        b.close();
        let mut r = Unbits::new(&b.out);
        for v in odd {
            assert_eq!((r.flag(), r.number()), (Some(v & 1 == 0), Some(v)));
        }
        r.close();
        assert_eq!(r.get(1), None);
    }
}
