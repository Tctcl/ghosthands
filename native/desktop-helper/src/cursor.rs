//! A click-through, never-activated, topmost cursor overlay excluded from capture.

use std::ffi::c_void;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::time::Duration;

use windows::core::PCWSTR;
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetStockObject, SelectObject,
    SetBkMode, SetTextColor, TextOutW, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER,
    BI_RGB, BLENDFUNCTION, DEFAULT_GUI_FONT, DIB_RGB_COLORS, HGDIOBJ, TRANSPARENT,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, IsWindowVisible,
    PeekMessageW, RegisterClassExW, SetWindowDisplayAffinity, ShowWindow, UpdateLayeredWindow, MSG,
    PM_REMOVE, SW_HIDE, SW_SHOWNOACTIVATE, ULW_ALPHA, WDA_EXCLUDEFROMCAPTURE, WNDCLASSEXW,
    WNDCLASS_STYLES, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
    WS_EX_TRANSPARENT, WS_POPUP,
};

pub struct CursorRequest {
    pub show: bool,
    pub screen_x: i32,
    pub screen_y: i32,
    pub label: String,
    pub color: String,
    pub reply: Option<mpsc::Sender<()>>,
}

pub fn start() -> Sender<CursorRequest> {
    let (tx, rx) = mpsc::channel::<CursorRequest>();
    std::thread::Builder::new()
        .name("cursor".to_string())
        .spawn(move || unsafe {
            let _ = run(rx);
        })
        .expect("cursor thread");
    tx
}

/// How long the window's messages may wait.
const PUMP: Duration = Duration::from_millis(25);
static WINDOW: AtomicUsize = AtomicUsize::new(0);

/// Runs `work` without the cursor on the screen, because looking up what is at a point finds the cursor itself.
pub fn without<T>(work: impl FnOnce() -> T) -> T {
    let window = HWND(WINDOW.load(Ordering::SeqCst) as *mut _);
    unsafe {
        let shown = !window.0.is_null() && IsWindowVisible(window).as_bool();
        if shown {
            let _ = ShowWindow(window, SW_HIDE);
        }
        let result = work();
        if shown {
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
        }
        result
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe extern "system" fn window_proc(
    window: HWND,
    message: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    DefWindowProcW(window, message, wparam, lparam)
}

fn parse_color(text: &str) -> (u8, u8, u8) {
    let trimmed = text.trim().trim_start_matches('#');
    if trimmed.len() == 6 {
        if let (Ok(r), Ok(g), Ok(b)) = (
            u8::from_str_radix(&trimmed[0..2], 16),
            u8::from_str_radix(&trimmed[2..4], 16),
            u8::from_str_radix(&trimmed[4..6], 16),
        ) {
            return (r, g, b);
        }
    }
    (230, 80, 60)
}

fn inside_polygon(x: f32, y: f32, points: &[(f32, f32)]) -> bool {
    let mut inside = false;
    let mut j = points.len() - 1;
    for i in 0..points.len() {
        let (xi, yi) = points[i];
        let (xj, yj) = points[j];
        if ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
            inside = !inside;
        }
        j = i;
    }
    inside
}

unsafe fn make_window() -> Option<HWND> {
    let instance = GetModuleHandleW(None).ok()?;
    let class_name = wide("GhosthandsAgentCursor");
    let class = WNDCLASSEXW {
        cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
        style: WNDCLASS_STYLES(0),
        lpfnWndProc: Some(window_proc),
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: instance.into(),
        hIcon: Default::default(),
        hCursor: Default::default(),
        hbrBackground: Default::default(),
        lpszMenuName: PCWSTR::null(),
        lpszClassName: PCWSTR(class_name.as_ptr()),
        hIconSm: Default::default(),
    };
    let _ = RegisterClassExW(&class);
    let title = wide("");
    let style =
        WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
    let window = CreateWindowExW(
        style,
        PCWSTR(class_name.as_ptr()),
        PCWSTR(title.as_ptr()),
        WS_POPUP,
        0,
        0,
        1,
        1,
        None,
        None,
        Some(instance.into()),
        None,
    )
    .ok()?;
    let _ = SetWindowDisplayAffinity(window, WDA_EXCLUDEFROMCAPTURE);
    Some(window)
}

struct Surface {
    window: HWND,
    width: i32,
    height: i32,
}

unsafe fn render(surface: &Surface, request: &CursorRequest) {
    let (r, g, b) = parse_color(&request.color);
    let label = request.label.trim();
    let label_font_height = 12;
    let (mask, text_width, text_height) = if label.is_empty() {
        (Vec::new(), 0i32, 0i32)
    } else {
        let wide_label = wide(label);
        let measure_dc = CreateCompatibleDC(None);
        let font = GetStockObject(DEFAULT_GUI_FONT);
        let old = SelectObject(measure_dc, font);
        let mut size = SIZE::default();
        let _ = windows::Win32::Graphics::Gdi::GetTextExtentPoint32W(
            measure_dc,
            &wide_label[..wide_label.len() - 1],
            &mut size,
        );
        SelectObject(measure_dc, old);
        let _ = DeleteDC(measure_dc);
        let mask_width = size.cx.max(1) + 12;
        let mask_height = size.cy.max(label_font_height) + 6;
        let mask = text_into_mask(label, mask_width, mask_height);
        (mask, mask_width, mask_height)
    };
    let label_x = 16;
    let label_y = 14;
    let label_width = if label.is_empty() { 0 } else { text_width };
    let label_height = if label.is_empty() { 0 } else { text_height };
    let width = (label_x + label_width + 2).min(surface.width).max(22);
    let height = (label_y + label_height + 2).min(surface.height).max(22);
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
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
    let Ok(bitmap) = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
        return;
    };
    let dc = CreateCompatibleDC(None);
    let previous = SelectObject(dc, HGDIOBJ(bitmap.0));
    let len = (width * height * 4) as usize;
    let pixels = std::slice::from_raw_parts_mut(bits as *mut u8, len);
    pixels.fill(0);
    let put = |pixels: &mut [u8], x: i32, y: i32, alpha: u8, cr: u8, cg: u8, cb: u8| {
        if x < 0 || y < 0 || x >= width || y >= height {
            return;
        }
        let index = ((y * width + x) * 4) as usize;
        let a = alpha as u32;
        pixels[index] = (cb as u32 * a / 255) as u8;
        pixels[index + 1] = (cg as u32 * a / 255) as u8;
        pixels[index + 2] = (cr as u32 * a / 255) as u8;
        pixels[index + 3] = alpha;
    };
    let points = [
        (0.0f32, 0.0f32),
        (0.0, 17.0),
        (4.5, 12.5),
        (8.0, 20.0),
        (11.0, 18.5),
        (7.5, 11.0),
        (13.0, 11.0),
    ];
    for y in 0..22 {
        for x in 0..18 {
            let fx = x as f32 + 0.5;
            let fy = y as f32 + 0.5;
            let inside = inside_polygon(fx, fy, &points);
            if inside {
                let near_edge = ![-1.0, 1.0]
                    .iter()
                    .all(|dx| inside_polygon(fx + dx, fy, &points))
                    || ![-1.0, 1.0]
                        .iter()
                        .all(|dy| inside_polygon(fx, fy + dy, &points));
                if near_edge {
                    put(pixels, x, y, 255, 255, 255, 255);
                } else {
                    put(pixels, x, y, 255, r, g, b);
                }
            }
        }
    }
    if !label.is_empty() {
        // Rounded label background.
        for y in 0..label_height {
            for x in 0..label_width {
                let corner_x = x < 5 || x >= label_width - 5;
                let corner_y = y < 5 || y >= label_height - 5;
                if corner_x && corner_y {
                    let cx = if x < 5 { 5 - x } else { x - (label_width - 6) };
                    let cy = if y < 5 { 5 - y } else { y - (label_height - 6) };
                    if cx * cx + cy * cy > 25 {
                        continue;
                    }
                }
                let coverage = mask
                    .get((y * label_width + x) as usize)
                    .copied()
                    .unwrap_or(0) as u32;
                let mix = |channel: u8| -> u8 {
                    ((u32::from(channel) * (255 - coverage) + 255 * coverage) / 255) as u8
                };
                let mr = mix(r);
                let mg = mix(g);
                let mb = mix(b);
                put(pixels, label_x + x, label_y + y, 255, mr, mg, mb);
            }
        }
    }
    let size = SIZE {
        cx: width,
        cy: height,
    };
    let destination = POINT {
        x: request.screen_x,
        y: request.screen_y,
    };
    let source = POINT { x: 0, y: 0 };
    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        BlendFlags: 0,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
    };
    let _ = UpdateLayeredWindow(
        surface.window,
        None,
        Some(&destination),
        Some(&size),
        Some(dc),
        Some(&source),
        COLORREF(0),
        Some(&blend),
        ULW_ALPHA,
    );
    let _ = ShowWindow(surface.window, SW_SHOWNOACTIVATE);
    SelectObject(dc, previous);
    let _ = DeleteDC(dc);
    let _ = DeleteObject(HGDIOBJ(bitmap.0));
}

unsafe fn text_into_mask(text: &str, width: i32, height: i32) -> Vec<u8> {
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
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
    let Ok(bitmap) = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
        return Vec::new();
    };
    let len = (width * height * 4) as usize;
    std::slice::from_raw_parts_mut(bits as *mut u8, len).fill(0);
    let dc = CreateCompatibleDC(None);
    let previous = SelectObject(dc, HGDIOBJ(bitmap.0));
    let font = GetStockObject(DEFAULT_GUI_FONT);
    let previous_font = SelectObject(dc, font);
    let _ = SetBkMode(dc, TRANSPARENT);
    let _ = SetTextColor(dc, COLORREF(0x00ff_ffff));
    let wide_text: Vec<u16> = text.encode_utf16().collect();
    let _ = TextOutW(dc, 6, 3, &wide_text);
    SelectObject(dc, previous_font);
    SelectObject(dc, previous);
    let _ = DeleteDC(dc);
    let source = std::slice::from_raw_parts(bits as *const u8, len);
    let coverage: Vec<u8> = source
        .as_chunks::<4>()
        .0
        .iter()
        .map(|pixel| pixel[0])
        .collect();
    let _ = DeleteObject(HGDIOBJ(bitmap.0));
    coverage
}

unsafe fn run(rx: mpsc::Receiver<CursorRequest>) -> Option<()> {
    let window = make_window()?;
    WINDOW.store(window.0 as usize, Ordering::SeqCst);
    let surface = Surface {
        window,
        width: 320,
        height: 64,
    };
    loop {
        // A window that never answers its messages makes other programs wait for it.
        let mut message = MSG::default();
        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
            DispatchMessageW(&message);
        }
        let request = match rx.recv_timeout(PUMP) {
            Ok(request) => request,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        if request.show {
            render(&surface, &request);
        } else {
            let _ = ShowWindow(window, SW_HIDE);
        }
        if let Some(reply) = request.reply {
            let _ = reply.send(());
        }
    }
    let _ = DestroyWindow(window);
    Some(())
}
