//! A click-through, never-activated, topmost cursor overlay excluded from capture.

use std::ffi::c_void;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::time::Duration;

use windows::core::PCWSTR;
use windows::Win32::Foundation::{COLORREF, HWND, POINT, SIZE};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject,
    GetTextExtentPoint32W, MonitorFromPoint, SelectObject, SetBkMode, SetTextCharacterExtra,
    SetTextColor, TextOutW, AC_SRC_ALPHA, AC_SRC_OVER, ANTIALIASED_QUALITY, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DIB_RGB_COLORS,
    FF_MODERN, FIXED_PITCH, FW_MEDIUM, HGDIOBJ, MONITOR_DEFAULTTONEAREST, OUT_DEFAULT_PRECIS,
    TRANSPARENT,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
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
    pub face: Option<String>,
    pub hat: Option<String>,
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

/// The dark theme's --agent-1 to --agent-6, the same as src/shared/cursor-shape.ts.
const AGENT_COLORS: [(u8, u8, u8); 6] = [
    (0x7c, 0xf2, 0xc4),
    (0xff, 0xc6, 0x5c),
    (0xff, 0x8f, 0xb8),
    (0x7c, 0xc8, 0xff),
    (0xc0, 0xa8, 0xff),
    (0xc5, 0xe8, 0x6c),
];
const ON_AGENT: (u8, u8, u8) = (0x0f, 0x11, 0x15);
const DEFAULT_COLOR: (u8, u8, u8) = AGENT_COLORS[0];

const MARK_WIDTH: f32 = 24.0;
const MARK_HEIGHT: f32 = 32.5;
const VIEWBOX_X: f32 = 10.0;
const VIEWBOX_Y: f32 = 1.0;
const VIEWBOX_WIDTH: f32 = 45.0;
const VIEWBOX_HEIGHT: f32 = 61.0;
/// The mark is translated by (-7, -2), so this is its top-left from the point.
const MARK_OFFSET_X: f32 = -7.0;
const MARK_OFFSET_Y: f32 = -2.0;
/// The pointer point is this far from the bitmap's top-left, leaving room for the outline and hats.
const ANCHOR_X: f32 = 16.0;
const ANCHOR_Y: f32 = 16.0;
/// The label box begins at (21, 10) from the pointer point, as in the app.
const LABEL_OFFSET_X: f32 = 21.0;
const LABEL_OFFSET_Y: f32 = 10.0;
const SAMPLES: usize = 4;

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
    DEFAULT_COLOR
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Face {
    Normal,
    Happy,
    Sleepy,
    Wink,
    Love,
    Cool,
}

impl Face {
    fn parse(value: Option<&str>) -> Face {
        match value
            .map(|text| text.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("happy") => Face::Happy,
            Some("sleepy") => Face::Sleepy,
            Some("wink") => Face::Wink,
            Some("love") => Face::Love,
            Some("cool") => Face::Cool,
            _ => Face::Normal,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Hat {
    None,
    Crown,
    Party,
    Bow,
    Flower,
    Halo,
    Top,
}

impl Hat {
    fn parse(value: Option<&str>) -> Hat {
        match value
            .map(|text| text.trim().to_ascii_lowercase())
            .as_deref()
        {
            Some("crown") => Hat::Crown,
            Some("party") => Hat::Party,
            Some("bow") => Hat::Bow,
            Some("flower") => Hat::Flower,
            Some("halo") => Hat::Halo,
            Some("top_hat") => Hat::Top,
            _ => Hat::None,
        }
    }
}

#[derive(Clone, Copy)]
enum Paint {
    Ink,
    Agent,
    Slot(usize),
}

impl Paint {
    fn rgb(self, agent: (u8, u8, u8)) -> (u8, u8, u8) {
        match self {
            Paint::Ink => ON_AGENT,
            Paint::Agent => agent,
            Paint::Slot(slot) => AGENT_COLORS
                .get(slot.saturating_sub(1))
                .copied()
                .unwrap_or(AGENT_COLORS[0]),
        }
    }
}

#[derive(Clone, Copy)]
enum ShapeKind {
    Path(&'static str),
    Rect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        rx: f32,
    },
    Circle {
        cx: f32,
        cy: f32,
        r: f32,
    },
    Ellipse {
        cx: f32,
        cy: f32,
        rx: f32,
        ry: f32,
    },
}

#[derive(Clone, Copy)]
struct Shape {
    kind: ShapeKind,
    fill: Option<Paint>,
    stroke: Option<Paint>,
    stroke_width: f32,
    transform: Option<&'static str>,
}

fn plain(kind: ShapeKind) -> Shape {
    Shape {
        kind,
        fill: None,
        stroke: None,
        stroke_width: 0.0,
        transform: None,
    }
}

fn filled(kind: ShapeKind, fill: Paint) -> Shape {
    Shape {
        fill: Some(fill),
        ..plain(kind)
    }
}

fn stroked(kind: ShapeKind, stroke: Paint, stroke_width: f32) -> Shape {
    Shape {
        stroke: Some(stroke),
        stroke_width,
        ..plain(kind)
    }
}

fn filled_stroked(kind: ShapeKind, fill: Paint, stroke: Paint, stroke_width: f32) -> Shape {
    Shape {
        fill: Some(fill),
        stroke: Some(stroke),
        stroke_width,
        ..plain(kind)
    }
}

fn ghost_kinds() -> [ShapeKind; 4] {
    [
        ShapeKind::Rect {
            x: 20.0,
            y: 5.0,
            width: 10.0,
            height: 30.0,
            rx: 5.0,
        },
        ShapeKind::Circle {
            cx: 37.5,
            cy: 22.5,
            r: 5.5,
        },
        ShapeKind::Circle {
            cx: 46.0,
            cy: 27.5,
            r: 5.0,
        },
        ShapeKind::Path(
            "M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z",
        ),
    ]
}

fn face_shapes(face: Face) -> Vec<Shape> {
    let normal_eye = |cx: f32| ShapeKind::Ellipse {
        cx,
        cy: 40.0,
        rx: 2.6,
        ry: 3.6,
    };
    match face {
        Face::Normal => vec![
            filled(normal_eye(27.0), Paint::Ink),
            filled(normal_eye(37.0), Paint::Ink),
        ],
        Face::Happy => vec![stroked(
            ShapeKind::Path("M23.5 41.500q3.5-5 7 0M33.5 41.500q3.5-5 7 0"),
            Paint::Ink,
            2.6,
        )],
        Face::Sleepy => vec![stroked(
            ShapeKind::Path("M23.5 40q3.5 3.5 7 0M33.5 40q3.5 3.5 7 0"),
            Paint::Ink,
            2.6,
        )],
        Face::Wink => vec![
            filled(normal_eye(27.0), Paint::Ink),
            stroked(
                ShapeKind::Path("M33.5 41.500q3.5-5 7 0"),
                Paint::Ink,
                2.6,
            ),
        ],
        Face::Love => vec![filled(
            ShapeKind::Path("M27 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700zM37 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700z"),
            Paint::Ink,
        )],
        Face::Cool => vec![filled(
            ShapeKind::Path("M20.5 36.500h23v3a4.7 4.7 0 0 1-9.5 1h-4a4.7 4.7 0 0 1-9.5-1z"),
            Paint::Ink,
        )],
    }
}

fn hat_shapes(hat: Hat) -> Vec<Shape> {
    match hat {
        Hat::None => Vec::new(),
        Hat::Crown => vec![filled_stroked(
            ShapeKind::Path("M33 21V8l5 5 5-8 5 8 5-5v13z"),
            Paint::Slot(2),
            Paint::Ink,
            2.0,
        )],
        Hat::Party => vec![
            filled_stroked(
                ShapeKind::Path("M34 21L43 1l9 20z"),
                Paint::Slot(3),
                Paint::Ink,
                2.0,
            ),
            stroked(ShapeKind::Path("M39 10l8 2M36.5 16l13 3"), Paint::Ink, 2.0),
            filled_stroked(
                ShapeKind::Circle {
                    cx: 43.0,
                    cy: 1.0,
                    r: 3.0,
                },
                Paint::Slot(2),
                Paint::Ink,
                2.0,
            ),
        ],
        Hat::Bow => vec![
            filled_stroked(
                ShapeKind::Path("M43 17L33 10v14zM43 17l10-7v14z"),
                Paint::Slot(3),
                Paint::Ink,
                2.0,
            ),
            filled_stroked(
                ShapeKind::Circle {
                    cx: 43.0,
                    cy: 17.0,
                    r: 3.0,
                },
                Paint::Slot(3),
                Paint::Ink,
                2.0,
            ),
        ],
        Hat::Flower => {
            const TURNS: [&str; 5] = [
                "rotate(0 43 16)",
                "rotate(72 43 16)",
                "rotate(144 43 16)",
                "rotate(216 43 16)",
                "rotate(288 43 16)",
            ];
            let mut shapes: Vec<Shape> = TURNS
                .iter()
                .map(|transform| Shape {
                    transform: Some(transform),
                    ..filled_stroked(
                        ShapeKind::Circle {
                            cx: 43.0,
                            cy: 10.5,
                            r: 4.5,
                        },
                        Paint::Slot(4),
                        Paint::Ink,
                        2.0,
                    )
                })
                .collect();
            shapes.push(filled_stroked(
                ShapeKind::Circle {
                    cx: 43.0,
                    cy: 16.0,
                    r: 3.5,
                },
                Paint::Slot(2),
                Paint::Ink,
                2.0,
            ));
            shapes
        }
        Hat::Halo => vec![
            stroked(
                ShapeKind::Ellipse {
                    cx: 43.0,
                    cy: 10.0,
                    rx: 10.0,
                    ry: 4.0,
                },
                Paint::Ink,
                6.0,
            ),
            stroked(
                ShapeKind::Ellipse {
                    cx: 43.0,
                    cy: 10.0,
                    rx: 10.0,
                    ry: 4.0,
                },
                Paint::Slot(2),
                3.0,
            ),
        ],
        Hat::Top => vec![filled_stroked(
            ShapeKind::Path("M31 21h24v-4h-5V4H36v13h-5z"),
            Paint::Slot(5),
            Paint::Ink,
            2.0,
        )],
    }
}

// ---- Small SVG path flattener for the shapes above --------------------------

type Point = (f32, f32);

#[derive(Clone)]
struct Polyline {
    points: Vec<Point>,
    closed: bool,
}

struct PathReader<'a> {
    chars: &'a [char],
    at: usize,
}

impl<'a> PathReader<'a> {
    fn skip(&mut self) {
        while self.at < self.chars.len()
            && (self.chars[self.at].is_whitespace() || self.chars[self.at] == ',')
        {
            self.at += 1;
        }
    }

    fn peek(&mut self) -> Option<char> {
        self.skip();
        self.chars.get(self.at).copied()
    }

    fn number(&mut self) -> Option<f32> {
        self.skip();
        let start = self.at;
        if self.at < self.chars.len() && (self.chars[self.at] == '+' || self.chars[self.at] == '-')
        {
            self.at += 1;
        }
        let mut digits = false;
        while self.at < self.chars.len() && self.chars[self.at].is_ascii_digit() {
            self.at += 1;
            digits = true;
        }
        if self.at < self.chars.len() && self.chars[self.at] == '.' {
            self.at += 1;
            while self.at < self.chars.len() && self.chars[self.at].is_ascii_digit() {
                self.at += 1;
                digits = true;
            }
        }
        if !digits {
            self.at = start;
            return None;
        }
        if self.at < self.chars.len() && (self.chars[self.at] == 'e' || self.chars[self.at] == 'E')
        {
            let mark = self.at;
            self.at += 1;
            if self.at < self.chars.len()
                && (self.chars[self.at] == '+' || self.chars[self.at] == '-')
            {
                self.at += 1;
            }
            let mut exponent = false;
            while self.at < self.chars.len() && self.chars[self.at].is_ascii_digit() {
                self.at += 1;
                exponent = true;
            }
            if !exponent {
                self.at = mark;
            }
        }
        let text: String = self.chars[start..self.at].iter().collect();
        text.parse::<f32>().ok()
    }
}

fn vector_angle(ux: f32, uy: f32, vx: f32, vy: f32) -> f32 {
    let dot = ux * vx + uy * vy;
    let len = (ux * ux + uy * uy).sqrt() * (vx * vx + vy * vy).sqrt();
    if len == 0.0 {
        return 0.0;
    }
    let value = (dot / len).clamp(-1.0, 1.0);
    let sign = if ux * vy - uy * vx < 0.0 { -1.0 } else { 1.0 };
    sign * value.acos()
}

fn arc_points(
    from: Point,
    rx: f32,
    ry: f32,
    rotation: f32,
    large_arc: bool,
    sweep: bool,
    to: Point,
) -> Vec<Point> {
    let (x1, y1) = from;
    let (x2, y2) = to;
    let mut rx = rx.abs();
    let mut ry = ry.abs();
    if rx == 0.0 || ry == 0.0 {
        return vec![to];
    }
    let phi = rotation.to_radians();
    let (sin_phi, cos_phi) = phi.sin_cos();
    let dx = (x1 - x2) / 2.0;
    let dy = (y1 - y2) / 2.0;
    let x1p = cos_phi * dx + sin_phi * dy;
    let y1p = -sin_phi * dx + cos_phi * dy;
    let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if lambda > 1.0 {
        let scale = lambda.sqrt();
        rx *= scale;
        ry *= scale;
    }
    let numerator = (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p).max(0.0);
    let denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let sign = if large_arc != sweep { 1.0 } else { -1.0 };
    let factor = if denominator == 0.0 {
        0.0
    } else {
        sign * (numerator / denominator).sqrt()
    };
    let cxp = factor * (rx * y1p / ry);
    let cyp = factor * (-ry * x1p / rx);
    let cx = cos_phi * cxp - sin_phi * cyp + (x1 + x2) / 2.0;
    let cy = sin_phi * cxp + cos_phi * cyp + (y1 + y2) / 2.0;
    let ux = (x1p - cxp) / rx;
    let uy = (y1p - cyp) / ry;
    let vx = (-x1p - cxp) / rx;
    let vy = (-y1p - cyp) / ry;
    let start = vector_angle(1.0, 0.0, ux, uy);
    let mut delta = vector_angle(ux, uy, vx, vy);
    if !sweep && delta > 0.0 {
        delta -= std::f32::consts::TAU;
    } else if sweep && delta < 0.0 {
        delta += std::f32::consts::TAU;
    }
    let steps = ((delta.abs() / (std::f32::consts::FRAC_PI_8)).ceil() as usize).max(2);
    let mut points = Vec::with_capacity(steps);
    for step in 1..=steps {
        let angle = start + delta * (step as f32 / steps as f32);
        let (sin_a, cos_a) = angle.sin_cos();
        let x = cx + rx * cos_a * cos_phi - ry * sin_a * sin_phi;
        let y = cy + rx * cos_a * sin_phi + ry * sin_a * cos_phi;
        points.push((x, y));
    }
    points
}

fn flatten_path(d: &str) -> Vec<Polyline> {
    let chars: Vec<char> = d.chars().collect();
    let mut reader = PathReader {
        chars: &chars,
        at: 0,
    };
    let mut polylines: Vec<Polyline> = Vec::new();
    let mut points: Vec<Point> = Vec::new();
    let mut current = (0.0_f32, 0.0_f32);
    let mut start = current;
    let mut command: Option<char> = None;

    let flush = |polylines: &mut Vec<Polyline>, points: &mut Vec<Point>, closed: bool| {
        if !points.is_empty() {
            polylines.push(Polyline {
                points: std::mem::take(points),
                closed,
            });
        }
    };

    while let Some(ch) = reader.peek() {
        if ch.is_ascii_alphabetic() {
            reader.at += 1;
            if ch == 'z' || ch == 'Z' {
                flush(&mut polylines, &mut points, true);
                current = start;
                command = None;
                continue;
            }
            command = Some(ch);
        }
        let Some(cmd) = command else {
            reader.at += 1;
            continue;
        };
        let relative = cmd.is_ascii_lowercase();
        match cmd.to_ascii_uppercase() {
            'M' => {
                let Some(x) = reader.number() else { break };
                let Some(y) = reader.number() else { break };
                let point = if relative {
                    (current.0 + x, current.1 + y)
                } else {
                    (x, y)
                };
                flush(&mut polylines, &mut points, false);
                points.push(point);
                current = point;
                start = point;
                command = Some(if relative { 'l' } else { 'L' });
            }
            'L' => {
                let Some(x) = reader.number() else { break };
                let Some(y) = reader.number() else { break };
                let point = if relative {
                    (current.0 + x, current.1 + y)
                } else {
                    (x, y)
                };
                points.push(point);
                current = point;
            }
            'H' => {
                let Some(x) = reader.number() else { break };
                let point = (if relative { current.0 + x } else { x }, current.1);
                points.push(point);
                current = point;
            }
            'V' => {
                let Some(y) = reader.number() else { break };
                let point = (current.0, if relative { current.1 + y } else { y });
                points.push(point);
                current = point;
            }
            'Q' => {
                let Some(cx) = reader.number() else { break };
                let Some(cy) = reader.number() else { break };
                let Some(x) = reader.number() else { break };
                let Some(y) = reader.number() else { break };
                let control = if relative {
                    (current.0 + cx, current.1 + cy)
                } else {
                    (cx, cy)
                };
                let end = if relative {
                    (current.0 + x, current.1 + y)
                } else {
                    (x, y)
                };
                let p0 = current;
                let steps = 12;
                for step in 1..=steps {
                    let t = step as f32 / steps as f32;
                    let mt = 1.0 - t;
                    let px = mt * mt * p0.0 + 2.0 * mt * t * control.0 + t * t * end.0;
                    let py = mt * mt * p0.1 + 2.0 * mt * t * control.1 + t * t * end.1;
                    points.push((px, py));
                }
                current = end;
            }
            'A' => {
                let Some(rx) = reader.number() else { break };
                let Some(ry) = reader.number() else { break };
                let Some(rotation) = reader.number() else {
                    break;
                };
                let Some(large_arc) = reader.number() else {
                    break;
                };
                let Some(sweep) = reader.number() else { break };
                let Some(x) = reader.number() else { break };
                let Some(y) = reader.number() else { break };
                let end = if relative {
                    (current.0 + x, current.1 + y)
                } else {
                    (x, y)
                };
                points.extend(arc_points(
                    current,
                    rx,
                    ry,
                    rotation,
                    large_arc != 0.0,
                    sweep != 0.0,
                    end,
                ));
                current = end;
            }
            _ => break,
        }
    }
    flush(&mut polylines, &mut points, false);
    polylines
}

fn rounded_rect_points(x: f32, y: f32, width: f32, height: f32, rx: f32) -> Vec<Point> {
    let radius = rx.min(width / 2.0).min(height / 2.0).max(0.0);
    if radius == 0.0 {
        return vec![
            (x, y),
            (x + width, y),
            (x + width, y + height),
            (x, y + height),
        ];
    }
    let steps = 12;
    let corners = [
        (
            x + radius,
            y + radius,
            std::f32::consts::PI,
            1.5 * std::f32::consts::PI,
        ),
        (
            x + width - radius,
            y + radius,
            1.5 * std::f32::consts::PI,
            2.0 * std::f32::consts::PI,
        ),
        (
            x + width - radius,
            y + height - radius,
            0.0,
            std::f32::consts::FRAC_PI_2,
        ),
        (
            x + radius,
            y + height - radius,
            std::f32::consts::FRAC_PI_2,
            std::f32::consts::PI,
        ),
    ];
    let mut points = Vec::with_capacity(steps * 4);
    for (cx, cy, from, to) in corners {
        for step in 0..=steps {
            let angle = from + (to - from) * (step as f32 / steps as f32);
            let (sin_a, cos_a) = angle.sin_cos();
            points.push((cx + radius * cos_a, cy + radius * sin_a));
        }
    }
    points
}

fn ellipse_points(cx: f32, cy: f32, rx: f32, ry: f32) -> Vec<Point> {
    let steps = 48;
    let mut points = Vec::with_capacity(steps);
    for step in 0..steps {
        let angle = std::f32::consts::TAU * (step as f32 / steps as f32);
        let (sin_a, cos_a) = angle.sin_cos();
        points.push((cx + rx * cos_a, cy + ry * sin_a));
    }
    points
}

fn parse_rotate(transform: &str) -> Option<(f32, f32, f32)> {
    let inside = transform
        .trim()
        .strip_prefix("rotate(")?
        .strip_suffix(')')?;
    let values: Vec<f32> = inside
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse::<f32>().ok())
        .collect();
    match values.as_slice() {
        [angle] => Some((*angle, 0.0, 0.0)),
        [angle, cx, cy] => Some((*angle, *cx, *cy)),
        _ => None,
    }
}

fn apply_transform(points: &mut [Point], transform: Option<&str>) {
    let Some((angle, cx, cy)) = transform.and_then(parse_rotate) else {
        return;
    };
    let (sin_a, cos_a) = angle.to_radians().sin_cos();
    for (x, y) in points.iter_mut() {
        let dx = *x - cx;
        let dy = *y - cy;
        *x = cx + dx * cos_a - dy * sin_a;
        *y = cy + dx * sin_a + dy * cos_a;
    }
}

fn flatten_shape(shape: &Shape) -> Vec<Polyline> {
    match shape.kind {
        ShapeKind::Path(d) => flatten_path(d),
        ShapeKind::Rect {
            x,
            y,
            width,
            height,
            rx,
        } => vec![Polyline {
            points: rounded_rect_points(x, y, width, height, rx),
            closed: true,
        }],
        ShapeKind::Circle { cx, cy, r } => vec![Polyline {
            points: ellipse_points(cx, cy, r, r),
            closed: true,
        }],
        ShapeKind::Ellipse { cx, cy, rx, ry } => vec![Polyline {
            points: ellipse_points(cx, cy, rx, ry),
            closed: true,
        }],
    }
    .into_iter()
    .map(|mut line| {
        apply_transform(&mut line.points, shape.transform);
        line
    })
    .collect()
}

fn inside_polygon(x: f32, y: f32, points: &[Point]) -> bool {
    if points.len() < 3 {
        return false;
    }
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

fn distance_to_segment(x: f32, y: f32, a: Point, b: Point) -> f32 {
    let dx = b.0 - a.0;
    let dy = b.1 - a.1;
    let length_sq = dx * dx + dy * dy;
    if length_sq == 0.0 {
        return ((x - a.0).powi(2) + (y - a.1).powi(2)).sqrt();
    }
    let t = (((x - a.0) * dx + (y - a.1) * dy) / length_sq).clamp(0.0, 1.0);
    let px = a.0 + t * dx;
    let py = a.1 + t * dy;
    ((x - px).powi(2) + (y - py).powi(2)).sqrt()
}

fn inside_shape(polylines: &[Polyline], x: f32, y: f32) -> bool {
    polylines
        .iter()
        .any(|line| inside_polygon(x, y, &line.points))
}

fn near_shape_edge(polylines: &[Polyline], x: f32, y: f32, width: f32) -> bool {
    let half = width / 2.0;
    let half_sq = half * half;
    for line in polylines {
        if line.points.len() < 2 {
            if let Some(point) = line.points.first() {
                let dx = x - point.0;
                let dy = y - point.1;
                if dx * dx + dy * dy <= half_sq {
                    return true;
                }
            }
            continue;
        }
        for index in 0..line.points.len() - 1 {
            if distance_to_segment(x, y, line.points[index], line.points[index + 1]) <= half {
                return true;
            }
        }
        if line.closed {
            let last = line.points[line.points.len() - 1];
            let first = line.points[0];
            if distance_to_segment(x, y, last, first) <= half {
                return true;
            }
        }
    }
    false
}

fn shape_bounds(polylines: &[Polyline], shape: &Shape) -> Option<(f32, f32, f32, f32)> {
    let mut min_x = f32::INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    for line in polylines {
        for &(x, y) in &line.points {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    if !min_x.is_finite() {
        return None;
    }
    let pad = if shape.stroke.is_some() {
        shape.stroke_width / 2.0 + 0.1
    } else {
        0.1
    };
    Some((min_x - pad, min_y - pad, max_x + pad, max_y + pad))
}

struct ViewMap {
    pixel_scale: f32,
    svg_scale: f32,
    offset_x: f32,
    offset_y: f32,
    mark_x: f32,
    mark_y: f32,
}

impl ViewMap {
    fn new(pixel_scale: f32) -> Self {
        let svg_scale = (MARK_WIDTH / VIEWBOX_WIDTH).min(MARK_HEIGHT / VIEWBOX_HEIGHT);
        let offset_x = (MARK_WIDTH - VIEWBOX_WIDTH * svg_scale) / 2.0;
        let offset_y = (MARK_HEIGHT - VIEWBOX_HEIGHT * svg_scale) / 2.0;
        let mark_x = (ANCHOR_X + MARK_OFFSET_X) * pixel_scale;
        let mark_y = (ANCHOR_Y + MARK_OFFSET_Y) * pixel_scale;
        Self {
            pixel_scale,
            svg_scale,
            offset_x,
            offset_y,
            mark_x,
            mark_y,
        }
    }

    fn to_view(&self, device_x: f32, device_y: f32) -> (f32, f32) {
        let local_x = (device_x - self.mark_x) / self.pixel_scale;
        let local_y = (device_y - self.mark_y) / self.pixel_scale;
        (
            VIEWBOX_X + (local_x - self.offset_x) / self.svg_scale,
            VIEWBOX_Y + (local_y - self.offset_y) / self.svg_scale,
        )
    }

    fn to_device_x(&self, view_x: f32) -> f32 {
        self.mark_x + (self.offset_x + (view_x - VIEWBOX_X) * self.svg_scale) * self.pixel_scale
    }

    fn to_device_y(&self, view_y: f32) -> f32 {
        self.mark_y + (self.offset_y + (view_y - VIEWBOX_Y) * self.svg_scale) * self.pixel_scale
    }
}

struct Image {
    width: i32,
    height: i32,
    pixels: Vec<u8>,
    anchor_x: i32,
    anchor_y: i32,
}

impl Image {
    fn new(width: i32, height: i32, anchor_x: i32, anchor_y: i32) -> Self {
        Self {
            width,
            height,
            pixels: vec![0; (width * height * 4) as usize],
            anchor_x,
            anchor_y,
        }
    }

    fn blend(&mut self, x: i32, y: i32, color: (u8, u8, u8), coverage: f32) {
        if x < 0 || y < 0 || x >= self.width || y >= self.height {
            return;
        }
        let alpha = coverage.clamp(0.0, 1.0);
        if alpha <= 0.0 {
            return;
        }
        let index = ((y * self.width + x) * 4) as usize;
        let inverse = 1.0 - alpha;
        let (r, g, b) = color;
        let src_b = b as f32 * alpha;
        let src_g = g as f32 * alpha;
        let src_r = r as f32 * alpha;
        let src_a = 255.0 * alpha;
        self.pixels[index] = (src_b + self.pixels[index] as f32 * inverse)
            .round()
            .clamp(0.0, 255.0) as u8;
        self.pixels[index + 1] = (src_g + self.pixels[index + 1] as f32 * inverse)
            .round()
            .clamp(0.0, 255.0) as u8;
        self.pixels[index + 2] = (src_r + self.pixels[index + 2] as f32 * inverse)
            .round()
            .clamp(0.0, 255.0) as u8;
        self.pixels[index + 3] = (src_a + self.pixels[index + 3] as f32 * inverse)
            .round()
            .clamp(0.0, 255.0) as u8;
    }

    fn paint_shape(&mut self, shape: &Shape, agent_color: (u8, u8, u8), map: &ViewMap) {
        let polylines = flatten_shape(shape);
        let Some((left, top, right, bottom)) = shape_bounds(&polylines, shape) else {
            return;
        };
        let min_x = (map.to_device_x(left).floor() as i32).max(0);
        let max_x = (map.to_device_x(right).ceil() as i32).min(self.width - 1);
        let min_y = (map.to_device_y(top).floor() as i32).max(0);
        let max_y = (map.to_device_y(bottom).ceil() as i32).min(self.height - 1);
        if min_x > max_x || min_y > max_y {
            return;
        }
        let fill_color = shape.fill.map(|paint| paint.rgb(agent_color));
        let stroke_color = shape.stroke.map(|paint| paint.rgb(agent_color));
        if fill_color.is_none() && stroke_color.is_none() {
            return;
        }
        let total = (SAMPLES * SAMPLES) as f32;
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let mut fill_hits = 0usize;
                let mut stroke_hits = 0usize;
                for sy in 0..SAMPLES {
                    let device_y = y as f32 + (sy as f32 + 0.5) / SAMPLES as f32;
                    for sx in 0..SAMPLES {
                        let device_x = x as f32 + (sx as f32 + 0.5) / SAMPLES as f32;
                        let (vx, vy) = map.to_view(device_x, device_y);
                        if fill_color.is_some() && inside_shape(&polylines, vx, vy) {
                            fill_hits += 1;
                        }
                        if stroke_color.is_some()
                            && shape.stroke_width > 0.0
                            && near_shape_edge(&polylines, vx, vy, shape.stroke_width)
                        {
                            stroke_hits += 1;
                        }
                    }
                }
                if let Some(color) = fill_color {
                    let coverage = fill_hits as f32 / total;
                    if coverage > 0.0 {
                        self.blend(x, y, color, coverage);
                    }
                }
                if let Some(color) = stroke_color {
                    let coverage = stroke_hits as f32 / total;
                    if coverage > 0.0 {
                        self.blend(x, y, color, coverage);
                    }
                }
            }
        }
    }

    fn paint_shapes(&mut self, shapes: &[Shape], agent_color: (u8, u8, u8), map: &ViewMap) {
        for shape in shapes {
            self.paint_shape(shape, agent_color, map);
        }
    }
}

fn rounded_rect_coverage(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, radius: f32) -> f32 {
    let cx = (x0 + x1) / 2.0;
    let cy = (y0 + y1) / 2.0;
    let half_w = (x1 - x0) / 2.0;
    let half_h = (y1 - y0) / 2.0;
    let radius = radius.min(half_w).min(half_h).max(0.0);
    let qx = (px - cx).abs() - (half_w - radius);
    let qy = (py - cy).abs() - (half_h - radius);
    let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    let inside = qx.max(qy).min(0.0);
    let distance = outside + inside - radius;
    (0.5 - distance).clamp(0.0, 1.0)
}

unsafe fn create_font(scale: f32) -> HGDIOBJ {
    let height = -((11.0 * scale).round() as i32).max(1);
    let face = wide("Consolas");
    let font = CreateFontW(
        height,
        0,
        0,
        0,
        FW_MEDIUM.0 as i32,
        0,
        0,
        0,
        DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS,
        CLIP_DEFAULT_PRECIS,
        ANTIALIASED_QUALITY,
        (FIXED_PITCH.0 as u32) | (FF_MODERN.0 as u32),
        PCWSTR(face.as_ptr()),
    );
    HGDIOBJ(font.0)
}

unsafe fn measure_text(text: &str, font: HGDIOBJ, scale: f32) -> (i32, i32) {
    let dc = CreateCompatibleDC(None);
    let previous_font = SelectObject(dc, font);
    let extra = ((11.0 * scale * 0.06).round() as i32).max(0);
    let _ = SetTextCharacterExtra(dc, extra);
    let chars: Vec<u16> = text.encode_utf16().collect();
    let mut size = SIZE::default();
    let _ = GetTextExtentPoint32W(dc, &chars, &mut size);
    SelectObject(dc, previous_font);
    let _ = DeleteDC(dc);
    let width = size.cx + extra * chars.len() as i32;
    let height = size.cy.max((11.0 * scale).round() as i32).max(1);
    (width, height)
}

unsafe fn text_coverage(text: &str, font: HGDIOBJ, width: i32, height: i32, scale: f32) -> Vec<u8> {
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
    let previous_font = SelectObject(dc, font);
    let extra = ((11.0 * scale * 0.06).round() as i32).max(0);
    let _ = SetTextCharacterExtra(dc, extra);
    let _ = SetBkMode(dc, TRANSPARENT);
    let _ = SetTextColor(dc, COLORREF(0x00ff_ffff));
    let wide_text: Vec<u16> = text.encode_utf16().collect();
    let _ = TextOutW(dc, 0, 0, &wide_text);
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

unsafe fn paint_label(image: &mut Image, label: &str, color: (u8, u8, u8), scale: f32) {
    if label.is_empty() {
        return;
    }
    let font = create_font(scale);
    let (text_w, text_h) = measure_text(label, font, scale);
    let pad_x = (8.0 * scale).round() as i32;
    let pad_y = (1.0 * scale).round() as i32;
    let line_h = (16.0 * scale).round() as i32;
    let box_w = text_w + 2 * pad_x;
    let box_h = line_h + 2 * pad_y;
    let ring = (scale).max(1.0);
    let anchor_x = image.anchor_x as f32;
    let anchor_y = image.anchor_y as f32;
    let x0 = anchor_x + LABEL_OFFSET_X * scale;
    let y0 = anchor_y + LABEL_OFFSET_Y * scale;
    let x1 = x0 + box_w as f32;
    let y1 = y0 + box_h as f32;
    let outer = (x0 - ring, y0 - ring, x1 + ring, y1 + ring);
    for y in 0..image.height {
        for x in 0..image.width {
            let px = x as f32 + 0.5;
            let py = y as f32 + 0.5;
            let outer_cov = rounded_rect_coverage(
                px,
                py,
                outer.0,
                outer.1,
                outer.2,
                outer.3,
                (outer.3 - outer.1) / 2.0,
            );
            if outer_cov > 0.0 {
                image.blend(x, y, ON_AGENT, outer_cov);
            }
            let inner_cov = rounded_rect_coverage(px, py, x0, y0, x1, y1, (y1 - y0) / 2.0);
            if inner_cov > 0.0 {
                image.blend(x, y, color, inner_cov);
            }
        }
    }
    let coverage = text_coverage(label, font, text_w.max(1), text_h.max(1), scale);
    let _ = DeleteObject(font);
    let text_x = (x0 + pad_x as f32).round() as i32;
    let text_y = (y0 + (box_h as f32 - text_h as f32) / 2.0).round() as i32;
    for ty in 0..text_h {
        for tx in 0..text_w {
            let index = (ty * text_w.max(1) + tx) as usize;
            let alpha = coverage.get(index).copied().unwrap_or(0);
            if alpha > 0 {
                image.blend(text_x + tx, text_y + ty, ON_AGENT, alpha as f32 / 255.0);
            }
        }
    }
}

unsafe fn render_image(
    label: &str,
    color: (u8, u8, u8),
    face: Face,
    hat: Hat,
    scale: f32,
) -> Image {
    let scale = scale.max(0.5);
    let label: String = label
        .trim()
        .chars()
        .take(200)
        .collect::<String>()
        .to_uppercase();
    let anchor_x = (ANCHOR_X * scale).round() as i32;
    let anchor_y = (ANCHOR_Y * scale).round() as i32;
    let (label_w, label_h) = if label.is_empty() {
        (0, 0)
    } else {
        let font = create_font(scale);
        let (text_w, _) = measure_text(&label, font, scale);
        let _ = DeleteObject(font);
        let pad_x = (8.0 * scale).round() as i32;
        let pad_y = (1.0 * scale).round() as i32;
        let line_h = (16.0 * scale).round() as i32;
        (
            text_w + 2 * pad_x + (2.0 * scale).ceil() as i32,
            line_h + 2 * pad_y + (2.0 * scale).ceil() as i32,
        )
    };
    let label_right = if label.is_empty() {
        0
    } else {
        anchor_x + ((LABEL_OFFSET_X + 2.0) * scale).ceil() as i32 + label_w
    };
    let label_bottom = if label.is_empty() {
        0
    } else {
        anchor_y + ((LABEL_OFFSET_Y + 2.0) * scale).ceil() as i32 + label_h
    };
    let mark_right = anchor_x + ((MARK_OFFSET_X + MARK_WIDTH + 4.0) * scale).ceil() as i32;
    let mark_bottom = anchor_y + ((MARK_OFFSET_Y + MARK_HEIGHT + 4.0) * scale).ceil() as i32;
    let width = mark_right
        .max(label_right)
        .max((ANCHOR_X * 2.0 * scale) as i32)
        .max(1);
    let height = mark_bottom
        .max(label_bottom)
        .max((ANCHOR_Y * 2.0 * scale) as i32)
        .max(1);
    let mut image = Image::new(width, height, anchor_x, anchor_y);
    let map = ViewMap::new(scale);

    let ghost_kinds = ghost_kinds();
    let outline: Vec<Shape> = ghost_kinds
        .iter()
        .map(|kind| filled_stroked(*kind, Paint::Ink, Paint::Ink, 7.0))
        .collect();
    image.paint_shapes(&outline, color, &map);
    let body: Vec<Shape> = ghost_kinds
        .iter()
        .map(|kind| filled(*kind, Paint::Agent))
        .collect();
    image.paint_shapes(&body, color, &map);
    image.paint_shapes(&face_shapes(face), color, &map);
    image.paint_shapes(&hat_shapes(hat), color, &map);
    paint_label(&mut image, &label, color, scale);
    image
}

fn monitor_scale(point: POINT) -> f32 {
    unsafe {
        let monitor = MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST);
        let mut dpi_x = 96u32;
        let mut dpi_y = 96u32;
        if GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok() && dpi_x > 0
        {
            dpi_x as f32 / 96.0
        } else {
            1.0
        }
    }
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
}

unsafe fn render(surface: &Surface, request: &CursorRequest) {
    let color = parse_color(&request.color);
    let face = Face::parse(request.face.as_deref());
    let hat = Hat::parse(request.hat.as_deref());
    let point = POINT {
        x: request.screen_x,
        y: request.screen_y,
    };
    let scale = monitor_scale(point);
    let image = render_image(&request.label, color, face, hat, scale);
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: image.width,
            biHeight: -image.height,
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
    let len = (image.width * image.height * 4) as usize;
    std::slice::from_raw_parts_mut(bits as *mut u8, len).copy_from_slice(&image.pixels);
    let size = SIZE {
        cx: image.width,
        cy: image.height,
    };
    let destination = POINT {
        x: request.screen_x - image.anchor_x,
        y: request.screen_y - image.anchor_y,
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

unsafe fn run(rx: mpsc::Receiver<CursorRequest>) -> Option<()> {
    let window = make_window()?;
    WINDOW.store(window.0 as usize, Ordering::SeqCst);
    let surface = Surface { window };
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

#[cfg(test)]
mod tests {
    use super::*;

    fn pixel(image: &Image, x: i32, y: i32) -> [u8; 4] {
        let index = ((y * image.width + x) * 4) as usize;
        [
            image.pixels[index],
            image.pixels[index + 1],
            image.pixels[index + 2],
            image.pixels[index + 3],
        ]
    }

    #[test]
    fn ghost_has_the_agent_colour_at_its_middle_and_at_the_tip_point() {
        let color = (0x12, 0x34, 0x56);
        let image = unsafe { render_image("", color, Face::Normal, Hat::None, 1.0) };
        let tip = pixel(&image, image.anchor_x, image.anchor_y);
        assert_eq!(tip[3], 255, "the tip pixel is opaque at the pointer point");
        assert_ne!(&tip[..3], &[0, 0, 0]);
        let above = pixel(&image, image.anchor_x, image.anchor_y - 6);
        assert_eq!(above[3], 0, "nothing is drawn above the tip without a hat");

        let map = ViewMap::new(1.0);
        let middle_x = map.to_device_x(32.0).floor() as i32;
        let middle_y = map.to_device_y(40.0).floor() as i32;
        let middle = pixel(&image, middle_x, middle_y);
        assert_eq!(
            middle,
            [0x56, 0x34, 0x12, 255],
            "the middle is the agent's colour"
        );
    }

    #[test]
    fn tip_is_anchored_at_the_same_point_on_a_scaled_monitor() {
        let image =
            unsafe { render_image("agent", (0x7c, 0xf2, 0xc4), Face::Happy, Hat::Crown, 2.0) };
        assert_eq!(image.anchor_x, (ANCHOR_X * 2.0).round() as i32);
        assert_eq!(image.anchor_y, (ANCHOR_Y * 2.0).round() as i32);
        let tip = pixel(&image, image.anchor_x, image.anchor_y);
        assert_eq!(tip[3], 255);
    }
}
