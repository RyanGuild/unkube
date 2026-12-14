//! `#![no_std]` SPSC length-prefixed frame rings for the unkube Shape B fabric.
//!
//! Layout: see `LAYOUT.md`. Host unit tests use a `Vec<u8>` / stack buffer.
//! Wasm exports (C ABI) operate on offsets into the module's linear memory;
//! browser glue may also mirror the layout with Atomics on a `SharedArrayBuffer`.
//!
//! Host (`rlib`) builds keep `std` so `cargo test` works against the stable
//! precompiled libcore; `wasm32` builds are `no_std`.

#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic_handler(_: &core::panic::PanicInfo<'_>) -> ! {
    loop {}
}

pub mod layout;
pub mod ring;

pub use layout::{
    is_power_of_two, total_size, CONTROL_SIZE, FLAG_INITIALIZED, LEN_SIZE, MAGIC,
    MAX_FRAME_PAYLOAD, VERSION,
};
pub use ring::{Ring, RingError, RingMut, RingReader, RingWriter};

#[cfg(target_arch = "wasm32")]
mod wasm_abi {
    use super::*;
    use core::slice;

    /// Initialize a ring at `buf_ptr` with `capacity` payload bytes.
    /// Buffer must be at least `CONTROL_SIZE + capacity`. Returns 0 on ok, negative on error.
    #[no_mangle]
    pub unsafe extern "C" fn ring_init(buf_ptr: *mut u8, buf_len: usize, capacity: u32) -> i32 {
        if buf_ptr.is_null() {
            return -1;
        }
        let buf = slice::from_raw_parts_mut(buf_ptr, buf_len);
        match RingMut::init(buf, capacity) {
            Ok(_) => 0,
            Err(RingError::BufferTooSmall) => -2,
            Err(RingError::BadCapacity) => -3,
            Err(_) => -1,
        }
    }

    /// Attach / validate an existing ring. Returns capacity on ok, negative on error.
    #[no_mangle]
    pub unsafe extern "C" fn ring_attach(buf_ptr: *const u8, buf_len: usize) -> i32 {
        if buf_ptr.is_null() {
            return -1;
        }
        let buf = slice::from_raw_parts(buf_ptr, buf_len);
        match Ring::attach(buf) {
            Ok(r) => r.capacity() as i32,
            Err(RingError::BadMagic) => -10,
            Err(RingError::BadVersion) => -11,
            Err(RingError::BadCapacity) => -12,
            Err(RingError::NotInitialized) => -13,
            Err(RingError::BufferTooSmall) => -14,
        }
    }

    /// Push a frame. Returns 1 on success, 0 on full/oversize (drops++), negative on bad args.
    #[no_mangle]
    pub unsafe extern "C" fn ring_try_push(
        buf_ptr: *mut u8,
        buf_len: usize,
        data_ptr: *const u8,
        data_len: usize,
    ) -> i32 {
        if buf_ptr.is_null() || (data_len > 0 && data_ptr.is_null()) {
            return -1;
        }
        let buf = slice::from_raw_parts_mut(buf_ptr, buf_len);
        let data = if data_len == 0 {
            &[][..]
        } else {
            slice::from_raw_parts(data_ptr, data_len)
        };
        match RingMut::attach(buf) {
            Ok(mut ring) => {
                if ring.try_push(data) {
                    1
                } else {
                    0
                }
            }
            Err(_) => -2,
        }
    }

    /// Pop a frame into `out_ptr`. Returns payload length, 0 if empty, negative on error.
    #[no_mangle]
    pub unsafe extern "C" fn ring_try_pop(
        buf_ptr: *mut u8,
        buf_len: usize,
        out_ptr: *mut u8,
        out_len: usize,
    ) -> i32 {
        if buf_ptr.is_null() || out_ptr.is_null() || out_len == 0 {
            return -1;
        }
        let buf = slice::from_raw_parts_mut(buf_ptr, buf_len);
        let out = slice::from_raw_parts_mut(out_ptr, out_len);
        match RingMut::attach(buf) {
            Ok(mut ring) => match ring.try_pop(out) {
                Some(n) => n as i32,
                None => 0,
            },
            Err(_) => -2,
        }
    }

    #[no_mangle]
    pub unsafe extern "C" fn ring_drops(buf_ptr: *const u8, buf_len: usize) -> i32 {
        if buf_ptr.is_null() {
            return -1;
        }
        let buf = slice::from_raw_parts(buf_ptr, buf_len);
        match Ring::attach(buf) {
            Ok(r) => r.drops() as i32,
            Err(_) => -2,
        }
    }

    #[no_mangle]
    pub extern "C" fn ring_magic() -> u32 {
        MAGIC
    }

    #[no_mangle]
    pub extern "C" fn ring_version() -> u32 {
        VERSION as u32
    }

    #[no_mangle]
    pub extern "C" fn ring_control_size() -> u32 {
        CONTROL_SIZE as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ring::RingMut;

    fn make_buf(cap: u32) -> Vec<u8> {
        vec![0u8; total_size(cap)]
    }

    #[test]
    fn push_pop_one_frame() {
        let mut buf = make_buf(256);
        let mut ring = RingMut::init(&mut buf, 256).unwrap();
        assert!(ring.try_push(b"hello"));
        let mut out = [0u8; 64];
        let n = ring.try_pop(&mut out).unwrap();
        assert_eq!(&out[..n], b"hello");
        assert_eq!(ring.drops(), 0);
    }

    #[test]
    fn wrap_around() {
        // Small capacity forces wrap.
        let mut buf = make_buf(64);
        let mut ring = RingMut::init(&mut buf, 64).unwrap();
        // Fill with several frames then drain partially and push again.
        for i in 0..3 {
            let payload = [i as u8; 10];
            assert!(ring.try_push(&payload), "push {i}");
        }
        let mut out = [0u8; 32];
        assert_eq!(ring.try_pop(&mut out).unwrap(), 10);
        assert_eq!(&out[..10], &[0u8; 10]);
        // Push again across the wrap boundary.
        let payload = [0xABu8; 20];
        assert!(ring.try_push(&payload));
        while let Some(n) = ring.try_pop(&mut out) {
            assert!(n == 10 || n == 20);
        }
    }

    #[test]
    fn oversize_reject() {
        let mut buf = make_buf(64);
        let mut ring = RingMut::init(&mut buf, 64).unwrap();
        let big = vec![1u8; 100];
        assert!(!ring.try_push(&big));
        assert_eq!(ring.drops(), 1);
        // Ring unchanged — still empty.
        let mut out = [0u8; 8];
        assert!(ring.try_pop(&mut out).is_none());
    }

    #[test]
    fn full_ring_drops() {
        let mut buf = make_buf(32);
        let mut ring = RingMut::init(&mut buf, 32).unwrap();
        // Each frame: 4 + 4 = 8 bytes; keep one free → max 3 frames (24 used, 8 free including empty slot).
        assert!(ring.try_push(&[1, 2, 3, 4]));
        assert!(ring.try_push(&[5, 6, 7, 8]));
        assert!(ring.try_push(&[9, 10, 11, 12]));
        assert!(!ring.try_push(&[13, 14, 15, 16]));
        assert_eq!(ring.drops(), 1);
        let mut out = [0u8; 8];
        assert_eq!(ring.try_pop(&mut out).unwrap(), 4);
        assert!(ring.try_push(&[13, 14, 15, 16]));
    }

    #[test]
    fn magic_mismatch_refuses_attach() {
        let mut buf = make_buf(64);
        let _ = RingMut::init(&mut buf, 64).unwrap();
        buf[0] = 0;
        assert_eq!(Ring::attach(&buf).unwrap_err(), RingError::BadMagic);
    }

    #[test]
    fn version_mismatch_refuses_attach() {
        let mut buf = make_buf(64);
        let _ = RingMut::init(&mut buf, 64).unwrap();
        buf[4] = 99;
        assert_eq!(Ring::attach(&buf).unwrap_err(), RingError::BadVersion);
    }

    #[test]
    fn bad_capacity_refuses_init() {
        let mut buf = make_buf(64);
        assert_eq!(
            RingMut::init(&mut buf, 60).unwrap_err(),
            RingError::BadCapacity
        );
    }

    #[test]
    fn empty_pop_none() {
        let mut buf = make_buf(64);
        let mut ring = RingMut::init(&mut buf, 64).unwrap();
        let mut out = [0u8; 8];
        assert!(ring.try_pop(&mut out).is_none());
    }

    #[test]
    fn writer_reader_api() {
        let mut buf = make_buf(128);
        let ring = RingMut::init(&mut buf, 128).unwrap();
        let mut w = RingWriter::from_mut(ring);
        assert!(w.try_push(b"abc"));
        let ring = w.into_inner();
        let mut r = RingReader::from_mut(ring);
        let mut out = [0u8; 8];
        assert_eq!(r.try_pop(&mut out).unwrap(), 3);
        assert_eq!(&out[..3], b"abc");
    }
}
