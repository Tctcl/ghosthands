//! Native Windows camera helper for Ghosthands.
//!
//! This crate builds both the helper executable (`ghosthands-camera-helper`)
//! and the COM server DLL (`ghosthands_camera_helper.dll`) that provides the
//! Media Foundation virtual camera media source (Windows 11) and the
//! DirectShow video input filter (Windows 10).

pub mod backend;
pub mod dshow;
pub mod mf;
pub mod protocol;
pub mod registration;
pub mod ring;
pub mod ring_win;

use std::ffi::c_void;

use windows::core::{implement, BOOL, GUID, HRESULT, IUnknown, Interface, Ref, Result};
use windows::Win32::Foundation::{E_FAIL, E_POINTER, S_FALSE, S_OK};
use windows::Win32::System::Com::{IClassFactory, IClassFactory_Impl};

#[derive(Clone, Copy)]
enum ClassKind {
    MediaSource,
    DirectShowFilter,
}

const CLASS_E_CLASSNOTAVAILABLE: HRESULT = HRESULT(0x8004_0111_u32 as i32);

#[implement(IClassFactory)]
struct HelperClassFactory {
    kind: ClassKind,
}

impl IClassFactory_Impl for HelperClassFactory_Impl {
    fn CreateInstance(
        &self,
        punkouter: Ref<'_, IUnknown>,
        riid: *const GUID,
        ppvobject: *mut *mut c_void,
    ) -> Result<()> {
        if punkouter.cloned().is_some() {
            return Err(E_FAIL.into());
        }
        if riid.is_null() || ppvobject.is_null() {
            return Err(E_POINTER.into());
        }
        let unknown: IUnknown = match self.kind {
            ClassKind::MediaSource => {
                let source = mf::create_media_source()?;
                source.cast::<IUnknown>()?
            }
            ClassKind::DirectShowFilter => {
                let filter = dshow::create_filter()?;
                filter.cast::<IUnknown>()?
            }
        };
        let hr = unsafe { unknown.query(riid, ppvobject) };
        if hr.is_ok() {
            Ok(())
        } else {
            Err(hr.into())
        }
    }

    fn LockServer(&self, _flock: BOOL) -> Result<()> {
        Ok(())
    }
}

#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(
    rclsid: *const GUID,
    riid: *const GUID,
    ppv: *mut *mut c_void,
) -> HRESULT {
    if rclsid.is_null() || riid.is_null() || ppv.is_null() {
        return E_POINTER;
    }
    let clsid = unsafe { *rclsid };
    let kind = if clsid == registration::MF_SOURCE_CLSID {
        Some(ClassKind::MediaSource)
    } else if clsid == registration::FILTER_CLSID {
        Some(ClassKind::DirectShowFilter)
    } else {
        None
    };
    let Some(kind) = kind else {
        return CLASS_E_CLASSNOTAVAILABLE;
    };
    let factory: IClassFactory = HelperClassFactory { kind }.into();
    match factory.cast::<IUnknown>() {
        Ok(unknown) => unsafe { unknown.query(riid, ppv) },
        Err(error) => error.code(),
    }
}

#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    // COM keeps the DLL loaded while the frame server or an app might hold objects.
    S_FALSE
}

#[no_mangle]
pub extern "system" fn DllRegisterServer() -> HRESULT {
    match registration::current_dll_path()
        .and_then(|path| registration::register_server(&path, registration::FRIENDLY_NAME))
    {
        Ok(()) => S_OK,
        Err(message) => {
            eprintln!("{message}");
            E_FAIL
        }
    }
}

#[no_mangle]
pub extern "system" fn DllUnregisterServer() -> HRESULT {
    match registration::unregister_server() {
        Ok(()) => S_OK,
        Err(message) => {
            eprintln!("{message}");
            E_FAIL
        }
    }
}
