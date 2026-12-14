//! SPSC length-prefixed frame ring over a shared byte buffer.

use core::sync::atomic::{AtomicU32, Ordering};

use crate::layout::{
    is_power_of_two, FLAG_INITIALIZED, LEN_SIZE, MAGIC, MAX_FRAME_PAYLOAD, OFF_CAPACITY, OFF_DROPS,
    OFF_FLAGS, OFF_GENERATION, OFF_HEAD, OFF_MAGIC, OFF_OVERRUNS, OFF_TAIL, OFF_VERSION, VERSION,
    CONTROL_SIZE,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RingError {
    BufferTooSmall,
    BadMagic,
    BadVersion,
    BadCapacity,
    NotInitialized,
}

/// View over a buffer that already has a valid control block (or will be init'd).
#[derive(Debug)]
pub struct Ring<'a> {
    buf: &'a [u8],
    capacity: u32,
}

/// Mutable view for init / writer+reader that need atomics.
#[derive(Debug)]
pub struct RingMut<'a> {
    buf: &'a mut [u8],
    capacity: u32,
}

fn read_u16_le(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([buf[off], buf[off + 1]])
}

fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn write_u16_le(buf: &mut [u8], off: usize, v: u16) {
    let b = v.to_le_bytes();
    buf[off] = b[0];
    buf[off + 1] = b[1];
}

fn write_u32_le(buf: &mut [u8], off: usize, v: u32) {
    let b = v.to_le_bytes();
    buf[off] = b[0];
    buf[off + 1] = b[1];
    buf[off + 2] = b[2];
    buf[off + 3] = b[3];
}

/// # Safety
/// `off` must be 4-byte aligned within `buf`, and no other aliasing `&mut` to that word.
unsafe fn atomic_u32(buf: &mut [u8], off: usize) -> &AtomicU32 {
    debug_assert!(off % 4 == 0);
    debug_assert!(off + 4 <= buf.len());
    &*(buf.as_ptr().add(off) as *const AtomicU32)
}

unsafe fn atomic_u32_ref(buf: &[u8], off: usize) -> &AtomicU32 {
    debug_assert!(off % 4 == 0);
    debug_assert!(off + 4 <= buf.len());
    &*(buf.as_ptr().add(off) as *const AtomicU32)
}

fn validate_header(buf: &[u8]) -> Result<u32, RingError> {
    if buf.len() < CONTROL_SIZE {
        return Err(RingError::BufferTooSmall);
    }
    let magic = read_u32_le(buf, OFF_MAGIC);
    if magic != MAGIC {
        return Err(RingError::BadMagic);
    }
    let version = read_u16_le(buf, OFF_VERSION);
    if version != VERSION {
        return Err(RingError::BadVersion);
    }
    let flags = read_u16_le(buf, OFF_FLAGS);
    if flags & FLAG_INITIALIZED == 0 {
        return Err(RingError::NotInitialized);
    }
    let capacity = read_u32_le(buf, OFF_CAPACITY);
    if !is_power_of_two(capacity) {
        return Err(RingError::BadCapacity);
    }
    if buf.len() < CONTROL_SIZE + capacity as usize {
        return Err(RingError::BufferTooSmall);
    }
    Ok(capacity)
}

impl<'a> Ring<'a> {
    pub fn attach(buf: &'a [u8]) -> Result<Self, RingError> {
        let capacity = validate_header(buf)?;
        Ok(Self { buf, capacity })
    }

    pub fn capacity(&self) -> u32 {
        self.capacity
    }

    pub fn drops(&self) -> u32 {
        unsafe { atomic_u32_ref(self.buf, OFF_DROPS).load(Ordering::SeqCst) }
    }

    pub fn generation(&self) -> u32 {
        unsafe { atomic_u32_ref(self.buf, OFF_GENERATION).load(Ordering::SeqCst) }
    }

    pub fn available_read(&self) -> u32 {
        let head = unsafe { atomic_u32_ref(self.buf, OFF_HEAD).load(Ordering::SeqCst) };
        let tail = unsafe { atomic_u32_ref(self.buf, OFF_TAIL).load(Ordering::SeqCst) };
        let mask = self.capacity - 1;
        (head.wrapping_sub(tail)) & mask
    }
}

impl<'a> RingMut<'a> {
    /// Initialize control block in `buf` for `capacity` payload bytes.
    pub fn init(buf: &'a mut [u8], capacity: u32) -> Result<Self, RingError> {
        if !is_power_of_two(capacity) || capacity < 8 {
            return Err(RingError::BadCapacity);
        }
        if buf.len() < CONTROL_SIZE + capacity as usize {
            return Err(RingError::BufferTooSmall);
        }
        buf[..CONTROL_SIZE + capacity as usize].fill(0);
        write_u32_le(buf, OFF_MAGIC, MAGIC);
        write_u16_le(buf, OFF_VERSION, VERSION);
        write_u16_le(buf, OFF_FLAGS, FLAG_INITIALIZED);
        write_u32_le(buf, OFF_CAPACITY, capacity);
        // head/tail/drops/generation already 0
        Ok(Self { buf, capacity })
    }

    pub fn attach(buf: &'a mut [u8]) -> Result<Self, RingError> {
        let capacity = validate_header(buf)?;
        Ok(Self { buf, capacity })
    }

    pub fn capacity(&self) -> u32 {
        self.capacity
    }

    pub fn drops(&self) -> u32 {
        unsafe { atomic_u32_ref(self.buf, OFF_DROPS).load(Ordering::SeqCst) }
    }

    pub fn bump_generation(&mut self) -> u32 {
        unsafe {
            atomic_u32(self.buf, OFF_GENERATION).fetch_add(1, Ordering::SeqCst) + 1
        }
    }

    fn mask(&self) -> u32 {
        self.capacity - 1
    }

    fn available_write(&self) -> u32 {
        let head = unsafe { atomic_u32_ref(self.buf, OFF_HEAD).load(Ordering::SeqCst) };
        let tail = unsafe { atomic_u32_ref(self.buf, OFF_TAIL).load(Ordering::SeqCst) };
        let mask = self.mask();
        (tail.wrapping_sub(head).wrapping_sub(1)) & mask
    }

    fn available_read(&self) -> u32 {
        let head = unsafe { atomic_u32_ref(self.buf, OFF_HEAD).load(Ordering::SeqCst) };
        let tail = unsafe { atomic_u32_ref(self.buf, OFF_TAIL).load(Ordering::SeqCst) };
        let mask = self.mask();
        (head.wrapping_sub(tail)) & mask
    }

    fn write_bytes(&mut self, mut offset: u32, data: &[u8]) {
        let cap = self.capacity as usize;
        let base = CONTROL_SIZE;
        let mut remaining = data;
        while !remaining.is_empty() {
            let off = offset as usize % cap;
            let space = cap - off;
            let n = remaining.len().min(space);
            self.buf[base + off..base + off + n].copy_from_slice(&remaining[..n]);
            remaining = &remaining[n..];
            offset = offset.wrapping_add(n as u32);
        }
    }

    fn read_bytes(&self, mut offset: u32, out: &mut [u8]) {
        let cap = self.capacity as usize;
        let base = CONTROL_SIZE;
        let mut written = 0;
        while written < out.len() {
            let off = offset as usize % cap;
            let space = cap - off;
            let n = (out.len() - written).min(space);
            out[written..written + n].copy_from_slice(&self.buf[base + off..base + off + n]);
            written += n;
            offset = offset.wrapping_add(n as u32);
        }
    }

    fn bump_drops(&mut self) {
        unsafe {
            atomic_u32(self.buf, OFF_DROPS).fetch_add(1, Ordering::SeqCst);
        }
    }

    /// Push one length-prefixed frame. Returns false if oversize or ring full (drops++).
    pub fn try_push(&mut self, payload: &[u8]) -> bool {
        let max = MAX_FRAME_PAYLOAD.min(self.capacity as usize - LEN_SIZE);
        if payload.len() > max {
            self.bump_drops();
            return false;
        }
        let need = (LEN_SIZE + payload.len()) as u32;
        if self.available_write() < need {
            self.bump_drops();
            return false;
        }
        let head = unsafe { atomic_u32(self.buf, OFF_HEAD).load(Ordering::SeqCst) };
        let mut len_bytes = [0u8; 4];
        len_bytes.copy_from_slice(&(payload.len() as u32).to_le_bytes());
        self.write_bytes(head, &len_bytes);
        self.write_bytes(head.wrapping_add(LEN_SIZE as u32), payload);
        let new_head = (head.wrapping_add(need)) & self.mask();
        unsafe {
            atomic_u32(self.buf, OFF_HEAD).store(new_head, Ordering::SeqCst);
        }
        true
    }

    /// Pop one frame into `out`. Returns payload length, or None if empty / truncated.
    pub fn try_pop(&mut self, out: &mut [u8]) -> Option<usize> {
        if self.available_read() < LEN_SIZE as u32 {
            return None;
        }
        let tail = unsafe { atomic_u32(self.buf, OFF_TAIL).load(Ordering::SeqCst) };
        let mut len_bytes = [0u8; 4];
        self.read_bytes(tail, &mut len_bytes);
        let len = u32::from_le_bytes(len_bytes) as usize;
        let max = MAX_FRAME_PAYLOAD.min(self.capacity as usize - LEN_SIZE);
        if len > max {
            // Corrupt / torn — count overrun and skip nothing (leave for operator).
            unsafe {
                atomic_u32(self.buf, OFF_OVERRUNS).fetch_add(1, Ordering::SeqCst);
            }
            return None;
        }
        let need = (LEN_SIZE + len) as u32;
        if self.available_read() < need {
            return None;
        }
        if out.len() < len {
            return None;
        }
        self.read_bytes(tail.wrapping_add(LEN_SIZE as u32), &mut out[..len]);
        let new_tail = (tail.wrapping_add(need)) & self.mask();
        unsafe {
            atomic_u32(self.buf, OFF_TAIL).store(new_tail, Ordering::SeqCst);
        }
        Some(len)
    }
}

/// Convenience wrappers matching the plan API names.
pub struct RingWriter<'a> {
    inner: RingMut<'a>,
}

pub struct RingReader<'a> {
    inner: RingMut<'a>,
}

impl<'a> RingWriter<'a> {
    pub fn from_mut(inner: RingMut<'a>) -> Self {
        Self { inner }
    }

    pub fn try_push(&mut self, payload: &[u8]) -> bool {
        self.inner.try_push(payload)
    }

    pub fn drops(&self) -> u32 {
        self.inner.drops()
    }

    pub fn into_inner(self) -> RingMut<'a> {
        self.inner
    }
}

impl<'a> RingReader<'a> {
    pub fn from_mut(inner: RingMut<'a>) -> Self {
        Self { inner }
    }

    pub fn try_pop(&mut self, out: &mut [u8]) -> Option<usize> {
        self.inner.try_pop(out)
    }

    pub fn drops(&self) -> u32 {
        self.inner.drops()
    }

    pub fn into_inner(self) -> RingMut<'a> {
        self.inner
    }
}
