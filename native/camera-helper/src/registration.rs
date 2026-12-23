//! Registers the camera DLL for the current user.
//!
//! `ghosthands-camera-helper register` writes under HKEY_CURRENT_USER, which
//! needs no administrator rights and leaves other accounts alone.

use windows::core::{PCWSTR, GUID};
use windows::Win32::Foundation::{HMODULE, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
use windows::Win32::System::LibraryLoader::{
    GetModuleFileNameW, GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
    GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteTreeW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE,
    REG_OPTION_NON_VOLATILE, REG_SZ,
};

pub const FRIENDLY_NAME: &str = "Ghosthands Camera";

/// CLSID of the DirectShow virtual camera source filter.
pub const FILTER_CLSID: GUID = GUID::from_u128(0x6a3e9d22_5e4b_4c7a_9a1d_2f6b7c8d9e02);
pub const FILTER_CLSID_STR: &str = "{6A3E9D22-5E4B-4C7A-9A1D-2F6B7C8D9E02}";

/// DirectShow's video input device category.
const VIDEO_INPUT_DEVICE_CATEGORY: &str = "{860BB310-5D01-11D0-BD3B-00A0C911CE86}";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn registry_error(operation: &str, code: WIN32_ERROR) -> String {
    format!("{operation} failed with Windows error {}.", code.0)
}

fn set_registry_string(key_path: &str, value_name: Option<&str>, value: &str) -> Result<(), String> {
    let key_path_w = wide(key_path);
    let class_w = wide("");
    let mut key = HKEY::default();
    let mut disposition = Default::default();
    let created = unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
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
    let deleted = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, PCWSTR(key_path_w.as_ptr())) };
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

/// Registers the camera filter for the current user.
/// The friendly name is what other programs show in their camera lists.
pub fn register_server(dll_path: &str, friendly_name: &str) -> Result<(), String> {
    let name = if friendly_name.trim().is_empty() {
        FRIENDLY_NAME
    } else {
        friendly_name.trim()
    };
    register_com_class(FILTER_CLSID_STR, name, dll_path)?;
    let instance = format!(
        "Software\\Classes\\CLSID\\{VIDEO_INPUT_DEVICE_CATEGORY}\\Instance\\{FILTER_CLSID_STR}"
    );
    set_registry_string(&instance, None, name)?;
    set_registry_string(&instance, Some("CLSID"), FILTER_CLSID_STR)?;
    set_registry_string(&instance, Some("FriendlyName"), name)?;
    Ok(())
}

/// Removes the camera registration.
pub fn unregister_server() -> Result<(), String> {
    let instance = format!(
        "Software\\Classes\\CLSID\\{VIDEO_INPUT_DEVICE_CATEGORY}\\Instance\\{FILTER_CLSID_STR}"
    );
    delete_registry_tree(&instance)?;
    unregister_com_class(FILTER_CLSID_STR)?;
    Ok(())
}

/// Full path of the DLL that contains the current code (for DllRegisterServer).
pub fn current_dll_path() -> Result<String, String> {
    let mut module = HMODULE::default();
    let address = PCWSTR(current_dll_path as *const () as *const u16);
    let flags = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
    unsafe { GetModuleHandleExW(flags, address, &mut module) }
        .map_err(|error| format!("Could not find the Ghosthands camera helper DLL: {error}"))?;
    let mut buffer = vec![0u16; 32_768];
    let length = unsafe { GetModuleFileNameW(Some(module), &mut buffer) } as usize;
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
