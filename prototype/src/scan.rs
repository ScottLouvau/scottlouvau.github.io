//! Find where query terms start in UTF-8 text, sixteen bytes at a time.
//! A WASM port of subtitle-search's raw-srt/tbl.rs for up to eight
//! terms. Word characters are ASCII letters and digits and every byte above
//! 0x7F, as in raw-search.js, so no block needs a Unicode slow path.
#![no_std]
use core::arch::wasm32::*;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}

#[derive(Clone, Copy)]
struct Table {
    low: [u8; 16],
    high: [u8; 16],
}
impl Table {
    const EMPTY: Self = Self {
        low: [0; 16],
        high: [0; 16],
    };
    const fn add(mut self, byte: u8, bit: u8) -> Self {
        self.low[(byte & 15) as usize] |= bit;
        self.high[(byte >> 4) as usize] |= bit;
        self
    }
    const fn words() -> Self {
        let mut t = Self::EMPTY;
        let mut b = 0;
        while b < 128 {
            let c = b | 32;
            // Rectangles in the nibble table: digits, a to o, p to z.
            t = match b {
                b'0'..=b'9' => t.add(b, 1),
                _ if c >= b'a' && c <= b'o' && b >= b'A' => t.add(b, 2),
                _ if c >= b'p' && c <= b'z' && b >= b'A' => t.add(b, 4),
                _ => t,
            };
            b += 1;
        }
        let mut i = 0;
        while i < 16 {
            t.low[i] |= 8;
            t.high[i] |= if i >= 8 { 8 } else { 0 };
            i += 1;
        }
        t
    }
    /// Bits survive when both halves of a byte allow them.
    #[inline(always)]
    fn classify(&self, low: v128, high: v128) -> v128 {
        let load = |t: &[u8; 16]| unsafe { v128_load(t.as_ptr().cast()) };
        v128_and(
            u8x16_swizzle(load(&self.low), low),
            u8x16_swizzle(load(&self.high), high),
        )
    }
}
static WORDS: Table = Table::words();

/// Bits by term for each of its first four bytes. Shorter terms need a
/// separator next, and then anything.
static mut TERMS: [Table; 4] = [Table::EMPTY; 4];
static mut SEPARATORS: [u8; 4] = [0; 4];

#[unsafe(no_mangle)]
pub extern "C" fn clear() {
    unsafe {
        TERMS = [Table::EMPTY; 4];
        SEPARATORS = [0; 4];
    }
}
/// Bytes are the first four of a lowercase term, little endian.
#[unsafe(no_mangle)]
pub extern "C" fn term(slot: u32, bytes: u32, length: usize) {
    let bit = 1 << slot;
    for i in 0..4 {
        unsafe {
            let t = &mut *(&raw mut TERMS[i]);
            let b = (bytes >> (8 * i)) as u8;
            if i < length {
                *t = t.add(b, bit);
                if b.is_ascii_lowercase() {
                    *t = t.add(b & !32, bit)
                }
            } else if i == length {
                SEPARATORS[i] |= bit
            } else {
                t.low.iter_mut().chain(&mut t.high).for_each(|m| *m |= bit)
            }
        }
    }
}

/// Write the byte offset and word ordinal of each candidate and return the
/// count. Text must be followed by 19 zero bytes. Four bytes are compared, so
/// the caller checks the rest of longer terms.
///
/// # Safety
/// `hits` needs room for one pair per word, at most length / 2 + 1.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn scan(text: *const u8, length: usize, hits: *mut [u32; 2]) -> usize {
    let tables = unsafe { TERMS };
    let separators = unsafe { SEPARATORS }.map(|s| u8x16_splat(s));
    let zero = u8x16_splat(0);
    let (mut ordinal, mut found) = (0, 0);
    // The start of the text counts as a separator.
    let mut last_gap = u8x16_splat(255);
    let mut last = [zero; 3];
    for block in 0..(length + 3).div_ceil(16) {
        let input = unsafe { v128_load(text.add(block * 16).cast()) };
        let (low, high) = (v128_and(input, u8x16_splat(15)), u8x16_shr(input, 4));
        let gap = u8x16_eq(WORDS.classify(low, high), zero);
        // Lane i describes a word starting three bytes before it.
        let before = i8x16_shuffle::<12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27>(
            last_gap, gap,
        );
        let first = i8x16_shuffle::<13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28>(
            last_gap, gap,
        );
        let starts = v128_andnot(before, first);
        let at = |i: usize| v128_or(tables[i].classify(low, high), v128_and(gap, separators[i]));
        let [a, b, c, d] = [at(0), at(1), at(2), at(3)];
        let a3 = i8x16_shuffle::<13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28>(
            last[0], a,
        );
        let b2 = i8x16_shuffle::<14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29>(
            last[1], b,
        );
        let c1 = i8x16_shuffle::<15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30>(
            last[2], c,
        );
        let terms = v128_and(v128_and(a3, b2), v128_and(c1, d));
        last_gap = gap;
        last = [a, b, c];

        let starts_mask = u8x16_bitmask(starts) as u32;
        let mut hit = !u8x16_bitmask(u8x16_eq(v128_and(terms, starts), zero)) as u32 & 0xffff;
        while hit != 0 {
            let lane = hit.trailing_zeros();
            let earlier = starts_mask & ((1 << lane) - 1);
            let offset = block as u32 * 16 + lane - 3;
            unsafe { *hits.add(found) = [offset, ordinal + earlier.count_ones()] };
            found += 1;
            hit &= hit - 1;
        }
        ordinal += starts_mask.count_ones();
    }
    found
}
