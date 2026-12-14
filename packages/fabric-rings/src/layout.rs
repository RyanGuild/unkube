//! Control-block offsets and constants. Keep in sync with `LAYOUT.md`.

/// `UKRG` — unkube ring magic.
pub const MAGIC: u32 = 0x554B_5247;
pub const VERSION: u16 = 1;
pub const CONTROL_SIZE: usize = 64;
pub const FLAG_INITIALIZED: u16 = 1;

pub const OFF_MAGIC: usize = 0;
pub const OFF_VERSION: usize = 4;
pub const OFF_FLAGS: usize = 6;
pub const OFF_CAPACITY: usize = 8;
pub const OFF_HEAD: usize = 16;
pub const OFF_TAIL: usize = 20;
pub const OFF_DROPS: usize = 24;
pub const OFF_OVERRUNS: usize = 28;
pub const OFF_GENERATION: usize = 32;

/// Length prefix is u32 LE.
pub const LEN_SIZE: usize = 4;
/// Soft max IPv4 frame payload we accept (also capped by capacity - 4).
pub const MAX_FRAME_PAYLOAD: usize = 65535;

#[inline]
pub fn is_power_of_two(n: u32) -> bool {
    n != 0 && (n & (n - 1)) == 0
}

#[inline]
pub fn total_size(capacity: u32) -> usize {
    CONTROL_SIZE + capacity as usize
}
