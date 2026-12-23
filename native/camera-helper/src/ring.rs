//! Shared-memory frame ring between the helper process and the in-process
//! camera DLL (the DirectShow filter).
//!
//! Layout (little-endian, all offsets relative to the mapping base):
//! - 0..64: header (magic, version, width, height, fps, pixel format,
//!   slot count, frame length, slot stride).
//! - 64..64 + 16 * 4: one slot header per slot (`seq` marker and `length`).
//! - 256..: slot payloads, each padded to a 64-byte boundary.
//!
//! Every slot marker is `seq * 2` when complete and `seq * 2 + 1` while being
//! written. A reader takes the newest complete slot, copies it and checks the
//! marker again, so a frame is either whole or retried, never torn.

use std::ptr;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};

use crate::protocol::expected_nv12_bytes;

pub const RING_MAGIC: u32 = 0x4748_4331; // "GHC1"
pub const RING_VERSION: u32 = 1;
pub const RING_SLOT_COUNT: usize = 4;
pub const RING_HEADER_SIZE: usize = 256;
const SLOT_META_OFFSET: usize = 64;
const SLOT_META_SIZE: usize = 16;
const MAX_SLOTS: usize = 8;

const OFF_MAGIC: usize = 0;
const OFF_VERSION: usize = 4;
const OFF_WIDTH: usize = 8;
const OFF_HEIGHT: usize = 12;
const OFF_FPS: usize = 16;
const OFF_FORMAT: usize = 20;
const OFF_SLOT_COUNT: usize = 24;
const OFF_FRAME_LEN: usize = 28;
const OFF_SLOT_STRIDE: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RingLayout {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub frame_len: usize,
    pub slot_count: usize,
    pub slot_stride: usize,
}

impl RingLayout {
    pub fn new(width: u32, height: u32, fps: u32) -> Result<Self, String> {
        if fps == 0 || fps > 240 {
            return Err(format!("The frame rate {fps} is outside 1 to 240 fps."));
        }
        let frame_len = expected_nv12_bytes(width, height)?;
        let slot_stride = align_up(frame_len, 64);
        Ok(Self {
            width,
            height,
            fps,
            frame_len,
            slot_count: RING_SLOT_COUNT,
            slot_stride,
        })
    }

    pub fn mapping_size(&self) -> usize {
        RING_HEADER_SIZE + self.slot_count * self.slot_stride
    }
}

fn align_up(value: usize, alignment: usize) -> usize {
    (value + alignment - 1) / alignment * alignment
}

fn slot_meta_offset(slot: usize) -> usize {
    SLOT_META_OFFSET + slot * SLOT_META_SIZE
}

fn slot_payload_offset(layout: &RingLayout, slot: usize) -> usize {
    RING_HEADER_SIZE + slot * layout.slot_stride
}

unsafe fn read_u32(base: *const u8, offset: usize) -> u32 {
    unsafe { (*(base.add(offset) as *const AtomicU32)).load(Ordering::Acquire) }
}

unsafe fn write_u32(base: *mut u8, offset: usize, value: u32) {
    unsafe { (*(base.add(offset) as *const AtomicU32)).store(value, Ordering::Release) };
}

/// Writes the header and empties the slot markers. Call before publishing the mapping.
pub unsafe fn initialize(base: *mut u8, layout: &RingLayout) {
    unsafe {
        // The magic goes in last, so a reader never trusts a half-written header.
        write_u32(base, OFF_MAGIC, 0);
        write_u32(base, OFF_VERSION, RING_VERSION);
        write_u32(base, OFF_WIDTH, layout.width);
        write_u32(base, OFF_HEIGHT, layout.height);
        write_u32(base, OFF_FPS, layout.fps);
        write_u32(base, OFF_FORMAT, 0);
        write_u32(base, OFF_SLOT_COUNT, layout.slot_count as u32);
        write_u32(base, OFF_FRAME_LEN, layout.frame_len as u32);
        write_u32(base, OFF_SLOT_STRIDE, layout.slot_stride as u32);
        for slot in 0..layout.slot_count {
            let meta = base.add(slot_meta_offset(slot));
            (*(meta as *const AtomicU64)).store(0, Ordering::Release);
            (*(meta.add(8) as *const AtomicU32)).store(0, Ordering::Release);
        }
        write_u32(base, OFF_MAGIC, RING_MAGIC);
    }
}

/// Marks the ring as unused.
///
/// # Safety
/// `base` must point to a writable mapping of at least the header size.
pub unsafe fn retire(base: *mut u8) {
    unsafe { write_u32(base, OFF_MAGIC, 0) };
}

/// Reads and validates the mapping header. `mapping_size` is the bytes mapped.
pub unsafe fn read_layout(base: *const u8, mapping_size: usize) -> Result<RingLayout, String> {
    let (magic, version) = unsafe { (read_u32(base, OFF_MAGIC), read_u32(base, OFF_VERSION)) };
    if magic != RING_MAGIC {
        return Err("The Ghosthands camera frame buffer has an unknown format.".to_string());
    }
    if version != RING_VERSION {
        return Err(format!("The Ghosthands camera frame buffer version {version} is not supported."));
    }
    let width = unsafe { read_u32(base, OFF_WIDTH) };
    let height = unsafe { read_u32(base, OFF_HEIGHT) };
    let fps = unsafe { read_u32(base, OFF_FPS) };
    let format = unsafe { read_u32(base, OFF_FORMAT) };
    let slot_count = unsafe { read_u32(base, OFF_SLOT_COUNT) } as usize;
    let frame_len = unsafe { read_u32(base, OFF_FRAME_LEN) } as usize;
    let slot_stride = unsafe { read_u32(base, OFF_SLOT_STRIDE) } as usize;
    if format != 0 {
        return Err(format!("The Ghosthands camera frame buffer uses pixel format {format}, not NV12 (0)."));
    }
    if slot_count == 0 || slot_count > MAX_SLOTS {
        return Err(format!("The Ghosthands camera frame buffer has {slot_count} slots."));
    }
    let layout = RingLayout::new(width, height, fps)?;
    if frame_len != layout.frame_len || slot_stride != layout.slot_stride || slot_count != layout.slot_count {
        return Err("The Ghosthands camera frame buffer header does not match its format.".to_string());
    }
    if mapping_size < layout.mapping_size() {
        return Err(format!(
            "The Ghosthands camera frame buffer is {mapping_size} bytes, smaller than the {} bytes needed.",
            layout.mapping_size()
        ));
    }
    Ok(layout)
}

pub struct RingWriter {
    base: *mut u8,
    layout: RingLayout,
    next_seq: u64,
}

// The mapping is only touched under the writer's single owner thread; the
// camera DLL reads concurrently through the lock-free slot markers.
unsafe impl Send for RingWriter {}

impl RingWriter {
    /// Initializes the header and starts the frame sequence at 1.
    ///
    /// # Safety
    /// `base` must point to a writable, page-aligned mapping of at least `layout.mapping_size()` bytes.
    pub unsafe fn new(base: *mut u8, layout: RingLayout) -> Self {
        unsafe { initialize(base, &layout) };
        Self { base, layout, next_seq: 1 }
    }

    pub fn layout(&self) -> &RingLayout {
        &self.layout
    }

    /// Copies one complete frame into the next slot and returns its sequence number.
    pub fn write_frame(&mut self, frame: &[u8]) -> Result<u64, String> {
        if frame.len() != self.layout.frame_len {
            return Err(format!(
                "The frame is {} bytes, but the active NV12 format needs {} bytes.",
                frame.len(),
                self.layout.frame_len
            ));
        }
        let seq = self.next_seq;
        self.next_seq += 1;
        let slot = ((seq - 1) as usize) % self.layout.slot_count;
        let meta = unsafe { self.base.add(slot_meta_offset(slot)) };
        let marker = unsafe { &*(meta as *const AtomicU64) };
        let length = unsafe { &*(meta.add(8) as *const AtomicU32) };
        let writing = seq * 2 + 1;
        marker.store(writing, Ordering::Release);
        length.store(frame.len() as u32, Ordering::Relaxed);
        let payload = unsafe { self.base.add(slot_payload_offset(&self.layout, slot)) };
        unsafe { ptr::copy_nonoverlapping(frame.as_ptr(), payload, frame.len()) };
        marker.store(seq * 2, Ordering::Release);
        Ok(seq)
    }
}

/// Reads the newest complete frame from a mapped ring. Safe to call concurrently with a writer.
pub struct RingReader {
    base: *const u8,
    layout: RingLayout,
}

unsafe impl Send for RingReader {}
unsafe impl Sync for RingReader {}

impl RingReader {
    /// # Safety
    /// `base` must point to a readable mapping of `mapping_size` bytes, alive for the reader's lifetime.
    pub unsafe fn new(base: *const u8, mapping_size: usize) -> Result<Self, String> {
        let layout = unsafe { read_layout(base, mapping_size)? };
        Ok(Self { base, layout })
    }

    pub fn layout(&self) -> &RingLayout {
        &self.layout
    }

    fn newest_marker(&self, out_slot: &mut usize, out_marker: &mut u64) -> bool {
        let mut best_seq = 0u64;
        let mut best_marker = 0u64;
        let mut best_slot = 0usize;
        for slot in 0..self.layout.slot_count {
            let meta = unsafe { self.base.add(slot_meta_offset(slot)) };
            let marker = unsafe { (*(meta as *const AtomicU64)).load(Ordering::Acquire) };
            if marker == 0 || marker % 2 != 0 {
                continue;
            }
            let seq = marker / 2;
            if seq > best_seq {
                best_seq = seq;
                best_marker = marker;
                best_slot = slot;
            }
        }
        if best_seq == 0 {
            return false;
        }
        *out_slot = best_slot;
        *out_marker = best_marker;
        true
    }

    /// The newest complete frame's sequence number, without copying it.
    pub fn newest_seq(&self) -> Option<u64> {
        let (mut slot, mut marker) = (0, 0);
        self.newest_marker(&mut slot, &mut marker).then_some(marker / 2)
    }

    /// Copies the newest complete frame into `out` and returns its sequence number.
    /// Returns `None` when no complete frame has been written yet or the frame keeps changing.
    pub fn read_latest(&self, out: &mut Vec<u8>) -> Option<u64> {
        for _ in 0..4 {
            let mut slot = 0usize;
            let mut marker = 0u64;
            if !self.newest_marker(&mut slot, &mut marker) {
                return None;
            }
            let meta = unsafe { self.base.add(slot_meta_offset(slot)) };
            let length = unsafe { (*(meta.add(8) as *const AtomicU32)).load(Ordering::Relaxed) } as usize;
            if length != self.layout.frame_len {
                continue;
            }
            out.resize(length, 0);
            let payload = unsafe { self.base.add(slot_payload_offset(&self.layout, slot)) };
            unsafe { ptr::copy_nonoverlapping(payload, out.as_mut_ptr(), length) };
            let after = unsafe { (*(meta as *const AtomicU64)).load(Ordering::Acquire) };
            if after == marker {
                return Some(marker / 2);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn buffer_for(layout: &RingLayout) -> Vec<u64> {
        let words = layout.mapping_size().div_ceil(8);
        vec![0u64; words]
    }

    #[test]
    fn layout_rounds_slots_and_sizes_nv12() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        assert_eq!(layout.frame_len, 12);
        assert_eq!(layout.slot_stride, 64);
        assert_eq!(layout.mapping_size(), 256 + 4 * 64);
        assert!(RingLayout::new(3, 2, 30).is_err());
        assert!(RingLayout::new(4, 2, 0).is_err());
    }

    #[test]
    fn writes_and_reads_the_latest_frame() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        let mut storage = buffer_for(&layout);
        let base = storage.as_mut_ptr().cast::<u8>();
        unsafe {
            let mut writer = RingWriter::new(base, layout);
            let reader = RingReader::new(base, layout.mapping_size()).unwrap();
            let mut out = Vec::new();
            assert_eq!(reader.read_latest(&mut out), None);

            let first = [1u8; 12];
            assert_eq!(writer.write_frame(&first).unwrap(), 1);
            assert_eq!(reader.read_latest(&mut out), Some(1));
            assert_eq!(out, first);
            assert_eq!(reader.layout(), &layout);

            let second = [2u8; 12];
            assert_eq!(writer.write_frame(&second).unwrap(), 2);
            assert_eq!(reader.read_latest(&mut out), Some(2));
            assert_eq!(out, second);
        }
    }

    #[test]
    fn wraps_around_and_rejects_wrong_lengths() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        let mut storage = buffer_for(&layout);
        let base = storage.as_mut_ptr().cast::<u8>();
        unsafe {
            let mut writer = RingWriter::new(base, layout);
            let reader = RingReader::new(base, layout.mapping_size()).unwrap();
            let mut out = Vec::new();
            for seq in 1..=(RING_SLOT_COUNT as u64 * 2 + 1) {
                let mut frame = [0u8; 12];
                frame[0] = seq as u8;
                assert_eq!(writer.write_frame(&frame).unwrap(), seq);
                assert_eq!(reader.read_latest(&mut out), Some(seq));
                assert_eq!(out[0], seq as u8);
            }
            assert!(writer.write_frame(&[0u8; 11]).is_err());
        }
    }

    #[test]
    fn ignores_in_progress_or_incomplete_slots() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        let mut storage = buffer_for(&layout);
        let base = storage.as_mut_ptr().cast::<u8>();
        unsafe {
            let mut writer = RingWriter::new(base, layout);
            let reader = RingReader::new(base, layout.mapping_size()).unwrap();
            let mut out = Vec::new();
            writer.write_frame(&[7u8; 12]).unwrap();
            let meta = base.add(slot_meta_offset(0));
            let marker = &*(meta as *const AtomicU64);
            marker.store(3, Ordering::Release); // seq 1 is being rewritten
            assert_eq!(reader.read_latest(&mut out), None);
            marker.store(2, Ordering::Release);
            assert_eq!(reader.read_latest(&mut out), Some(1));
        }
    }

    #[test]
    fn validates_the_header() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        let mut storage = buffer_for(&layout);
        let base = storage.as_mut_ptr().cast::<u8>();
        unsafe {
            assert!(read_layout(base, layout.mapping_size()).is_err());
            let _writer = RingWriter::new(base, layout);
            assert!(read_layout(base, layout.mapping_size() - 1).is_err());
            write_u32(base, OFF_MAGIC, RING_MAGIC + 1);
            assert!(read_layout(base, layout.mapping_size()).is_err());
        }
    }
}
