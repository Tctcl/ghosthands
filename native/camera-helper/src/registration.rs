//! COM and DirectShow registration for the helper DLL.
//!
//! `ghosthands-camera-helper register` (and regsvr32) writes the Media
//! Foundation media source and the DirectShow capture filter under HKLM,
//! which needs administrator rights once at install.

use std::ffi::c_void;

use windows::core::{PCWSTR, GUID};
use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
use windows::Win32::System::LibraryLoader::GetModuleFileNameW;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegSetValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_WRITE,
    REG_OPTION_NON_VOLATILE, REG_SZ,
};

use crate::ring::RING_MAGIC;

pub const FRIENDLY_NAME: &str = "Ghosthands Camera";

/// CLSID of the Media Foundation virtual camera media source (Windows 11).
pub const MF_SOURCE_CLSID: GUID = GUID::from_u128(0x6a3e9d22_5e4b_4c7a_9a1d_2f6b7c8d9e01);
pub const MF_SOURCE_CLSID_STR: &str = "{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E01}";

/// CLSID of the DirectShow virtual camera source filter (Windows 10).
pub const FILTER_CLSID: GUID = GUID::from_u128(0x6a3e9d22_5e4b_4c7a_9a1d_2f6b7c8d9e02);
pub const FILTER_CLSID_STR: &str = "{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E02}";

/// DirectShow's video input device category.
const VIDEO_INPUT_DEVICE_CATEGORY: &str = "{860BB310-5D01-11D0-BD3B-00A0C911CE86}";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn registry_error(operation: &str, code: WIN32_ERROR) -> String {
    if code == ERROR_ACCESS_DENIED {
        return format!(
            "{operation} needs administrator rights. Run \"ghosthands-camera-helper register\" from an elevated command prompt, then try again."
        );
    }
    format!("{operation} failed with Windows error {}.", code.0)
}

fn set_registry_string(key_path: &str, value_name: Option<&str>, value: &str) -> Result<(), String> {
    let key_path_w = wide(key_path);
    let class_w = wide("");
    let mut key = HKEY::default();
    let mut disposition = Default::default();
    let created = unsafe {
        RegCreateKeyExW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(key_path_w.as_ptr()),
            None,
            PCWSTR(class_w.as_ptr()),
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut key,
            Some(&mut disposition),
        )
    };
    if created != ERROR_SUCCESS {
        return Err(registry_error("Writing the camera registration", created));
    }
    let value_w = wide(value);
    let bytes: Vec<u8> = value_w.iter().flat_map(|unit| unit.to_le_bytes()).collect();
    let name_w = value_name.map(wide);
    let name_ptr = match &name_w {
        Some(text) => PCWSTR(text.as_ptr()),
        None => PCWSTR::null(),
    };
    let stored = unsafe { RegSetValueExW(key, name_ptr, None, REG_SZ, Some(&bytes)) };
    unsafe {
        let _ = RegCloseKey(key);
    }
    if stored != ERROR_SUCCESS {
        return Err(registry_error("Writing the camera registration", stored));
    }
    Ok(())
}

fn delete_registry_tree(key_path: &str) -> Result<(), String> {
    let key_path_w = wide(key_path);
    let deleted = unsafe { RegDeleteTreeW(HKEY_LOCAL_MACHINE, PCWSTR(key_path_w.as_ptr())) };
    if deleted == ERROR_SUCCESS || deleted == ERROR_FILE_NOT_FOUND || deleted == ERROR_PATH_NOT_FOUND {
        Ok(())
    } else {
        Err(registry_error("Removing the camera registration", deleted))
    }
}

fn register_com_class(clsid: &str, description: &str, dll_path: &str) -> Result<(), String> {
    let base = format!("Software\\Classes\\CLSID\\{clsid}");
    set_registry_string(&base, None, description)?;
    set_registry_string(&format!("{base}\\InprocServer32"), None, dll_path)?;
    set_registry_string(&format!("{base}\\InprocServer32"), Some("ThreadingModel"), "Both")
}

fn unregister_com_class(clsid: &str) -> Result<(), String> {
    delete_registry_tree(&format!("Software\\Classes\\CLSID\\{clsid}"))
}

/// Registers the Media Foundation media source and the DirectShow filter in HKLM.
/// The friendly name is configurable so other apps can show the phone's name.
pub fn register_server(dll_path: &str, friendly_name: &str) -> Result<(), String> {
    let name = if friendly_name.trim().is_empty() {
        FRIENDLY_NAME
    } else {
        friendly_name.trim()
    };
    register_com_class(MF_SOURCE_CLSID_STR, name, dll_path)?;
    register_com_class(FILTER_CLSID_STR, name, dll_path)?;
    let instance = format!(
        "Software\\Classes\\CLSID\\{VIDEO_INPUT_DEVICE_CATEGORY}\\Instance\\{FILTER_CLSID_STR}"
    );
    set_registry_string(&instance, None, name)?;
    set_registry_string(&instance, Some("CLSID"), FILTER_CLSID_STR)?;
    set_registry_string(&instance, Some("FriendlyName"), name)?;
    Ok(())
}

/// Removes both camera registrations from HKLM.
pub fn unregister_server() -> Result<(), String> {
    let instance = format!(
        "Software\\Classes\\CLSID\\{VIDEO_INPUT_DEVICE_CATEGORY}\\Instance\\{FILTER_CLSID_STR}"
    );
    delete_registry_tree(&instance)?;
    unregister_com_class(FILTER_CLSID_STR)?;
    unregister_com_class(MF_SOURCE_CLSID_STR)?;
    Ok(())
}

/// Full path of the DLL that contains the current code (for DllRegisterServer).
pub fn current_dll_path() -> Result<String, String> {
    let mut buffer = vec![0u16; 32_768];
    let length = unsafe { GetModuleFileNameW(None, &mut buffer) } as usize;
    if length == 0 || length >= buffer.len() {
        return Err("Could not find the Ghosthands camera helper DLL path.".to_string());
    }
    Ok(String::from_utf16_lossy(&buffer[..length]))
}

/// The DLL path the binary expects next to itself, for `register` and `unregister`.
pub fn dll_path_next_to_executable() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|error| format!("Could not find the helper executable: {error}"))?;
    let directory = exe
        .parent()
        .ok_or_else(|| "Could not find the folder that holds the helper executable.".to_string())?;
    Ok(directory.join("ghosthands_camera_helper.dll").to_string_lossy().into_owned())
}

/// Keeps a harmless reference to the ring magic in this module for shared diagnostics.
pub fn ring_magic() -> u32 {
    RING_MAGIC
}

// Keep c_void imported for the ctypes used in the DLL exports in lib.rs.
#[allow(dead_code)]
fn _assert_c_void_size() -> usize {
    std::mem::size_of::<c_void>()
}
