//! Windows named shared memory that carries the helper's frames to the camera COM server.

use std::ffi::c_void;

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, GetLastError, LocalFree, HANDLE, HLOCAL, INVALID_HANDLE_VALUE};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::System::Memory::{
    CreateFileMappingW, MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, VirtualQuery, FILE_MAP_READ, FILE_MAP_WRITE,
    MEMORY_BASIC_INFORMATION, MEMORY_MAPPED_VIEW_ADDRESS, PAGE_READWRITE,
};

use crate::ring::{RingLayout, RingReader, RingWriter};

const RING_NAMES: [&str; 2] = ["Global\\GhosthandsCameraRingV1", "Local\\GhosthandsCameraRingV1"];

// Allow the helper's user, Local Service (frame server) and Local System to open the mapping.
const RING_SDDL: &str = "D:(A;;GA;;;SY)(A;;GA;;;LS)(A;;GA;;;IU)(A;;GA;;;AU)";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn win_error(context: &str) -> String {
    let code = unsafe { GetLastError() };
    format!("{context} (Windows error {}).", code.0)
}

fn security_attributes() -> Result<(SECURITY_ATTRIBUTES, PSECURITY_DESCRIPTOR), String> {
    let sddl = wide(RING_SDDL);
    let mut descriptor = PSECURITY_DESCRIPTOR::default();
    unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            PCWSTR(sddl.as_ptr()),
            SDDL_REVISION_1,
            &mut descriptor,
            None,
        )
    }
    .map_err(|error| format!("Could not build the camera shared memory permissions: {error}"))?;
    let attributes = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor.0,
        bInheritHandle: false.into(),
    };
    Ok((attributes, descriptor))
}

/// The helper's write side of the named ring. The mapping exists while this value lives.
pub struct SharedRingWriter {
    mapping: HANDLE,
    view: *mut u8,
    writer: RingWriter,
    pub name: &'static str,
}

unsafe impl Send for SharedRingWriter {}

impl SharedRingWriter {
    pub fn create(layout: RingLayout) -> Result<Self, String> {
        let size = layout.mapping_size();
        if size > u32::MAX as usize {
            return Err("The camera frame ring is too large for a Windows file mapping.".to_string());
        }
        let (attributes, descriptor) = security_attributes()?;
        let mut last_error = String::new();
        let mut created: Option<(HANDLE, *mut u8, &'static str)> = None;
        for name in RING_NAMES {
            let wide_name = wide(name);
            let mapping = unsafe {
                CreateFileMappingW(
                    INVALID_HANDLE_VALUE,
                    Some(&attributes),
                    PAGE_READWRITE,
                    0,
                    size as u32,
                    PCWSTR(wide_name.as_ptr()),
                )
            };
            let mapping = match mapping {
                Ok(handle) => handle,
                Err(_) => {
                    last_error = win_error(&format!("Could not create the camera frame buffer {name}"));
                    continue;
                }
            };
            let view = unsafe { MapViewOfFile(mapping, FILE_MAP_WRITE, 0, 0, size) };
            if view.Value.is_null() {
                last_error = win_error("Could not map the camera frame buffer");
                unsafe {
                    let _ = CloseHandle(mapping);
                }
                continue;
            }
            created = Some((mapping, view.Value.cast::<u8>(), name));
            break;
        }
        unsafe {
            let _ = LocalFree(Some(HLOCAL(descriptor.0)));
        }
        let (mapping, view, name) = created.ok_or(last_error)?;
        let writer = unsafe { RingWriter::new(view, layout) };
        Ok(Self { mapping, view, writer, name })
    }

    pub fn frame_len(&self) -> usize {
        self.writer.layout().frame_len
    }

    pub fn write_frame(&mut self, frame: &[u8]) -> Result<u64, String> {
        self.writer.write_frame(frame)
    }
}

impl Drop for SharedRingWriter {
    fn drop(&mut self) {
        unsafe {
            let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.view.cast::<c_void>() });
            let _ = CloseHandle(self.mapping);
        }
    }
}

/// A read side of the named ring, opened lazily by the camera COM server.
pub struct SharedRingReader {
    mapping: HANDLE,
    view: *mut u8,
    reader: RingReader,
    pub name: &'static str,
}

unsafe impl Send for SharedRingReader {}
unsafe impl Sync for SharedRingReader {}

impl SharedRingReader {
    pub fn open() -> Result<Self, String> {
        let mut last_error = String::new();
        for name in RING_NAMES {
            let wide_name = wide(name);
            let mapping = unsafe { OpenFileMappingW(FILE_MAP_READ.0, false, PCWSTR(wide_name.as_ptr())) };
            let mapping = match mapping {
                Ok(handle) => handle,
                Err(_) => {
                    last_error = format!("The camera frame buffer {name} is not open.");
                    continue;
                }
            };
            let view = unsafe { MapViewOfFile(mapping, FILE_MAP_READ, 0, 0, 0) };
            if view.Value.is_null() {
                last_error = win_error("Could not map the camera frame buffer");
                unsafe {
                    let _ = CloseHandle(mapping);
                }
                continue;
            }
            let mut basic = MEMORY_BASIC_INFORMATION::default();
            let queried = unsafe {
                VirtualQuery(Some(view.Value), &mut basic, std::mem::size_of::<MEMORY_BASIC_INFORMATION>())
            };
            if queried == 0 || basic.RegionSize == 0 {
                last_error = win_error("Could not measure the camera frame buffer");
                unsafe {
                    let _ = UnmapViewOfFile(view);
                    let _ = CloseHandle(mapping);
                }
                continue;
            }
            let reader = match unsafe { RingReader::new(view.Value.cast::<u8>(), basic.RegionSize) } {
                Ok(reader) => reader,
                Err(error) => {
                    last_error = error;
                    unsafe {
                        let _ = UnmapViewOfFile(view);
                        let _ = CloseHandle(mapping);
                    }
                    continue;
                }
            };
            return Ok(Self { mapping, view: view.Value.cast::<u8>(), reader, name });
        }
        Err(last_error)
    }

    pub fn layout(&self) -> &RingLayout {
        self.reader.layout()
    }

    pub fn read_latest(&self, out: &mut Vec<u8>) -> Option<u64> {
        self.reader.read_latest(out)
    }
}

impl Drop for SharedRingReader {
    fn drop(&mut self) {
        unsafe {
            let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.view.cast::<c_void>() });
            let _ = CloseHandle(self.mapping);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passes_a_frame_through_named_shared_memory() {
        let layout = RingLayout::new(4, 2, 30).unwrap();
        let mut writer = SharedRingWriter::create(layout).expect("create ring");
        let reader = SharedRingReader::open().expect("open ring");
        assert_eq!(reader.layout(), &layout);
        let frame = [5u8; 12];
        assert_eq!(writer.write_frame(&frame).unwrap(), 1);
        let mut out = Vec::new();
        assert_eq!(reader.read_latest(&mut out), Some(1));
        assert_eq!(out, frame);
    }
}
