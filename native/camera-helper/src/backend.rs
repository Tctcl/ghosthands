//! Starts and stops the active virtual camera backend for the helper process.

use std::ffi::c_void;
use std::ptr;

use windows::core::{HRESULT, Interface, PCSTR, PCWSTR};
use windows::Win32::Media::MediaFoundation::{
    IMFAsyncCallback, IMFVirtualCamera, MFVirtualCameraAccess, MFVirtualCameraAccess_CurrentUser,
    MFVirtualCameraLifetime, MFVirtualCameraLifetime_Session, MFVirtualCameraType,
    MFVirtualCameraType_SoftwareCameraSource, MFStartup, MF_VERSION,
};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

use crate::registration::{FRIENDLY_NAME, MF_SOURCE_CLSID_STR};
use crate::ring::RingLayout;
use crate::ring_win::SharedRingWriter;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackendKind {
    Mf,
    DirectShow,
}

type CreateVirtualCameraFn = unsafe extern "system" fn(
    r#type: MFVirtualCameraType,
    lifetime: MFVirtualCameraLifetime,
    access: MFVirtualCameraAccess,
    friendly_name: PCWSTR,
    source_id: PCWSTR,
    categories: *const windows::core::GUID,
    category_count: u32,
    virtual_camera: *mut *mut c_void,
) -> HRESULT;

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Loads `MFCreateVirtualCamera` at runtime so the same executable still starts on Windows 10.
fn load_create_virtual_camera() -> Result<CreateVirtualCameraFn, String> {
    let library = wide("mfsensorgroup.dll");
    let module = unsafe { LoadLibraryW(PCWSTR(library.as_ptr())) }.map_err(|error| {
        format!(
            "The Windows 11 virtual camera library mfsensorgroup.dll could not be loaded ({error}). Use the directshow backend on Windows 10."
        )
    })?;
    let proc = unsafe { GetProcAddress(module, PCSTR(b"MFCreateVirtualCamera\0".as_ptr())) };
    let Some(proc) = proc else {
        return Err(
            "MFCreateVirtualCamera was not found. The Media Foundation virtual camera needs Windows 11 (build 22000 or later); use the directshow backend on Windows 10."
                .to_string(),
        );
    };
    let function: CreateVirtualCameraFn = unsafe { std::mem::transmute(proc) };
    Ok(function)
}

fn create_mf_virtual_camera(friendly_name: &str) -> Result<IMFVirtualCamera, String> {
    let create = load_create_virtual_camera()?;
    unsafe {
        MFStartup(MF_VERSION, 0).map_err(|error| format!("Media Foundation could not start: {error}"))?;
    }
    let friendly = wide(friendly_name);
    let source_id = wide(MF_SOURCE_CLSID_STR);
    let mut raw: *mut c_void = ptr::null_mut();
    let result = unsafe {
        create(
            MFVirtualCameraType_SoftwareCameraSource,
            MFVirtualCameraLifetime_Session,
            MFVirtualCameraAccess_CurrentUser,
            PCWSTR(friendly.as_ptr()),
            PCWSTR(source_id.as_ptr()),
            ptr::null(),
            0,
            &mut raw,
        )
    };
    if result.is_err() || raw.is_null() {
        return Err(format!(
            "MFCreateVirtualCamera failed (0x{:08X}). Make sure the camera helper DLL is registered and the camera is allowed in Windows privacy settings.",
            result.0 as u32
        ));
    }
    let camera: IMFVirtualCamera = unsafe { IMFVirtualCamera::from_raw(raw) };
    if let Err(error) = unsafe { camera.Start(None::<&IMFAsyncCallback>) } {
        unsafe {
            let _ = camera.Remove();
        }
        return Err(format!(
            "The virtual camera could not start ({error}). Run \"ghosthands-camera-helper register\" as administrator if it was not registered at install."
        ));
    }
    Ok(camera)
}

/// The running camera: shared memory for the COM server plus the optional MF registration.
pub struct ActiveCamera {
    ring: SharedRingWriter,
    virtual_camera: Option<IMFVirtualCamera>,
}

impl ActiveCamera {
    pub fn start(kind: BackendKind, layout: RingLayout, friendly_name: Option<&str>) -> Result<Self, String> {
        let ring = SharedRingWriter::create(layout)?;
        match kind {
            BackendKind::Mf => {
                let name = friendly_name.unwrap_or(FRIENDLY_NAME);
                let camera = create_mf_virtual_camera(name)?;
                Ok(Self { ring, virtual_camera: Some(camera) })
            }
            BackendKind::DirectShow => Ok(Self { ring, virtual_camera: None }),
        }
    }

    pub fn frame_len(&self) -> usize {
        self.ring.frame_len()
    }

    pub fn push_frame(&mut self, frame: &[u8]) -> Result<(), String> {
        self.ring.write_frame(frame)?;
        Ok(())
    }

    pub fn shutdown(&mut self) {
        if let Some(camera) = self.virtual_camera.take() {
            unsafe {
                let _ = camera.Stop();
                let _ = camera.Remove();
            }
        }
    }
}

impl Drop for ActiveCamera {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// Picks the backend when Ghosthands does not pass `--backend`.
pub fn detect_backend() -> BackendKind {
    if load_create_virtual_camera().is_ok() {
        BackendKind::Mf
    } else {
        BackendKind::DirectShow
    }
}

/// A small helper used by main to avoid an unused import warning on older Windows SDK features.
pub fn backend_label(kind: BackendKind) -> &'static str {
    match kind {
        BackendKind::Mf => "mf",
        BackendKind::DirectShow => "directshow",
    }
}
