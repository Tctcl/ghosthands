//! Window pictures through PrintWindow, encoded as JPEG.

use std::ffi::c_void;

use jpeg_encoder::{ColorType, Encoder};
use serde_json::{json, Value};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC, HGDIOBJ,
};
use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, PW_RENDERFULLCONTENT};

use crate::protocol::{Failure, Outcome};
use crate::win::{extended_frame, Target};

fn base64(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    let mut index = 0;
    while index + 3 <= data.len() {
        let a = u32::from(data[index]);
        let b = u32::from(data[index + 1]);
        let c = u32::from(data[index + 2]);
        let value = (a << 16) | (b << 8) | c;
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push(TABLE[((value >> 6) & 63) as usize] as char);
        out.push(TABLE[(value & 63) as usize] as char);
        index += 3;
    }
    let remaining = data.len() - index;
    if remaining == 1 {
        let value = u32::from(data[index]) << 16;
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push('=');
        out.push('=');
    } else if remaining == 2 {
        let value = (u32::from(data[index]) << 16) | (u32::from(data[index + 1]) << 8);
        out.push(TABLE[((value >> 18) & 63) as usize] as char);
        out.push(TABLE[((value >> 12) & 63) as usize] as char);
        out.push(TABLE[((value >> 6) & 63) as usize] as char);
        out.push('=');
    }
    out
}

pub fn picture(target: &Target, quality: i64) -> Outcome<Value> {
    let window = target.hwnd();
    let quality = quality.clamp(1, 100) as u8;
    unsafe {
        let mut window_rect = windows::Win32::Foundation::RECT::default();
        if GetWindowRect(window, &mut window_rect).is_err() {
            return Err(Failure::gone());
        }
        let full_width = window_rect.right - window_rect.left;
        let full_height = window_rect.bottom - window_rect.top;
        if full_width <= 0 || full_height <= 0 || full_width > 16_384 || full_height > 16_384 {
            return Err(Failure::failed("The window has no size to capture."));
        }
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: full_width,
                biHeight: -full_height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [Default::default(); 1],
        };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let bitmap =
            CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0).map_err(|error| {
                Failure::failed(format!("Could not create a picture buffer: {error}"))
            })?;
        let dc: HDC = CreateCompatibleDC(None);
        let previous = SelectObject(dc, HGDIOBJ(bitmap.0));
        let printed = PrintWindow(window, dc, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT));
        SelectObject(dc, previous);
        let _ = DeleteDC(dc);
        if !printed.as_bool() || bits.is_null() {
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            return Err(Failure::failed(
                "Windows did not draw this window into a picture.",
            ));
        }
        // Crop the invisible resize borders so the picture matches
        // DWMWA_EXTENDED_FRAME_BOUNDS.
        let frame = extended_frame(window);
        let crop_left = (frame.left - window_rect.left).clamp(0, full_width - 1);
        let crop_top = (frame.top - window_rect.top).clamp(0, full_height - 1);
        let crop_right = (frame.right - window_rect.left).clamp(crop_left + 1, full_width);
        let crop_bottom = (frame.bottom - window_rect.top).clamp(crop_top + 1, full_height);
        let width = crop_right - crop_left;
        let height = crop_bottom - crop_top;
        let source =
            std::slice::from_raw_parts(bits as *const u8, (full_width * full_height * 4) as usize);
        let mut rgb = Vec::with_capacity((width * height * 3) as usize);
        for y in crop_top..crop_bottom {
            let row = (y * full_width * 4) as usize;
            for x in crop_left..crop_right {
                let index = row + (x * 4) as usize;
                // BGRA in memory.
                rgb.push(source[index + 2]);
                rgb.push(source[index + 1]);
                rgb.push(source[index]);
            }
        }
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        let mut jpeg = Vec::new();
        let encoder = Encoder::new(&mut jpeg, quality);
        encoder
            .encode(&rgb, width as u16, height as u16, ColorType::Rgb)
            .map_err(|error| Failure::failed(format!("Could not encode the picture: {error}")))?;
        Ok(json!({
            "jpeg": base64(&jpeg),
            "width": width,
            "height": height,
        }))
    }
}
