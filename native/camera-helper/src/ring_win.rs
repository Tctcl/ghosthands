//! Windows named shared memory that carries the phone's pictures to the camera DLL.
//!
//! The memory is only visible in the user's own Windows session. It always has
//! the same size: a receiving program can keep it open while the phone's camera
//! restarts in another format, and Windows cannot resize an open mapping.

use std::ffi::c_void;

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL, INVALID_HANDLE_VALUE};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::System::Memory::{
    CreateFileMappingW, MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, FILE_MAP_READ, FILE_MAP_WRITE,
    MEMORY_MAPPED_VIEW_ADDRESS, PAGE_READWRITE,
};

use crate::ring::{read_layout, retire, RingLayout, RingReader, RingWriter, RING_HEADER_SIZE, RING_SLOT_COUNT};

const RING_NAME: PCWSTR = w!("Local\\GhosthandsCameraRingV2");
/// Room for four pictures of 3840 x 2160.
const CAPACITY: usize = RING_HEADER_SIZE + RING_SLOT_COUNT * (3840 * 2160 * 3 / 2);
// Local System and the people signed in to this session.
const RING_SDDL: PCWSTR = w!("D:(A;;GA;;;SY)(A;;GA;;;IU)");

/// A mapped view that closes itself.
struct Mapping {
    handle: HANDLE,
    view: *mut u8,
}

unsafe impl Send for Mapping {}
unsafe impl Sync for Mapping {}

impl Mapping {
    fn view(handle: HANDLE, write: bool) -> Result<Self, String> {
        let access = if write { FILE_MAP_WRITE } else { FILE_MAP_READ };
        let view = unsafe { MapViewOfFile(handle, access, 0, 0, CAPACITY) };
        if view.Value.is_null() {
            let error = windows::core::Error::from_thread();
            unsafe {
                let _ = CloseHandle(handle);
            }
            return Err(format!("Could not open the camera's shared memory: {error}"));
        }
        Ok(Self { handle, view: view.Value.cast::<u8>() })
    }
}

impl Drop for Mapping {
    fn drop(&mut self) {
        unsafe {
            let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.view.cast::<c_void>() });
            let _ = CloseHandle(self.handle);
        }
    }
}

/// The helper's write side.
pub struct SharedRingWriter {
    writer: RingWriter,
    mapping: Mapping,
}

impl SharedRingWriter {
    pub fn create(layout: RingLayout) -> Result<Self, String> {
        if layout.mapping_size() > CAPACITY {
            return Err(format!(
                "The virtual camera supports up to 3840 x 2160, not {} x {}. Choose a smaller camera resolution.",
                layout.width, layout.height
            ));
        }
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(RING_SDDL, SDDL_REVISION_1, &mut descriptor, None) }
            .map_err(|error| format!("Could not set the camera's memory permissions: {error}"))?;
        let attributes = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor.0,
            bInheritHandle: false.into(),
        };
        let handle = unsafe {
            CreateFileMappingW(INVALID_HANDLE_VALUE, Some(&attributes), PAGE_READWRITE, 0, CAPACITY as u32, RING_NAME)
        };
        unsafe {
            let _ = LocalFree(Some(HLOCAL(descriptor.0)));
        }
        let handle = handle.map_err(|error| format!("Could not create the camera's shared memory: {error}"))?;
        let mapping = Mapping::view(handle, true)?;
        let writer = unsafe { RingWriter::new(mapping.view, layout) };
        Ok(Self { writer, mapping })
    }

    pub fn write_frame(&mut self, frame: &[u8]) -> Result<u64, String> {
        self.writer.write_frame(frame)
    }
}

impl Drop for SharedRingWriter {
    fn drop(&mut self) {
        // Readers may keep the memory open; without a header they know the camera is off.
        unsafe { retire(self.mapping.view) };
    }
}

/// The read side, used by the camera DLL.
pub struct SharedRingReader {
    mapping: Mapping,
}

impl SharedRingReader {
    pub fn open() -> Result<Self, String> {
        let handle = unsafe { OpenFileMappingW(FILE_MAP_READ.0, false, RING_NAME) }
            .map_err(|_| "The phone's camera is not running in Ghosthands.".to_string())?;
        Ok(Self { mapping: Mapping::view(handle, false)? })
    }

    pub fn layout(&self) -> Result<RingLayout, String> {
        unsafe { read_layout(self.mapping.view, CAPACITY) }
    }

    /// Copies the newest picture, unless it is the one already seen or the camera changed meanwhile.
    pub fn read(&self, out: &mut Vec<u8>, seen: Option<u64>) -> Option<(RingLayout, u64)> {
        let reader = unsafe { RingReader::new(self.mapping.view, CAPACITY) }.ok()?;
        if seen.is_some() && reader.newest_seq() == seen {
            return None;
        }
        let seq = reader.read_latest(out)?;
        let layout = *reader.layout();
        (self.layout().ok()? == layout).then_some((layout, seq))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carries_pictures_and_survives_a_new_format() {
        let small = RingLayout::new(4, 2, 30).unwrap();
        let mut writer = SharedRingWriter::create(small).expect("create ring");
        let reader = SharedRingReader::open().expect("open ring");
        let mut out = Vec::new();
        assert_eq!(reader.read(&mut out, None), None);
        writer.write_frame(&[5u8; 12]).unwrap();
        assert_eq!(reader.read(&mut out, None), Some((small, 1)));
        assert_eq!(out, [5u8; 12]);
        assert_eq!(reader.read(&mut out, Some(1)), None);

        drop(writer);
        assert!(reader.layout().is_err());
        assert_eq!(reader.read(&mut out, None), None);

        let large = RingLayout::new(1920, 1080, 30).unwrap();
        let mut writer = SharedRingWriter::create(large).expect("create a larger ring while a reader is open");
        writer.write_frame(&vec![9u8; large.frame_len]).unwrap();
        assert_eq!(reader.read(&mut out, None), Some((large, 1)));
        assert_eq!(out.len(), large.frame_len);

        assert!(SharedRingWriter::create(RingLayout::new(4096, 4096, 30).unwrap()).is_err());
    }
}
