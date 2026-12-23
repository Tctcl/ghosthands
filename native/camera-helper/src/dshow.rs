//! DirectShow virtual camera source filter for Windows 10 and 11.
//!
//! The DLL is loaded into the receiving program (OBS, Discord, a browser), the
//! same way OBS's own virtual camera works. It must never bring that program
//! down: every pointer handed out is valid, and a missing or stopped phone
//! camera shows a black picture.

use std::ffi::c_void;
use std::mem::ManuallyDrop;
use std::ptr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use windows::core::{implement, IUnknownImpl, Interface, Ref, Result, BOOL, GUID, HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::{E_INVALIDARG, E_NOTIMPL, E_OUTOFMEMORY, E_POINTER, E_UNEXPECTED, SIZE, S_FALSE, S_OK};
use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
use windows::Win32::Media::DirectShow::{
    IAMStreamConfig, IAMStreamConfig_Impl, IBaseFilter, IBaseFilter_Impl, IEnumMediaTypes, IEnumMediaTypes_Impl,
    IEnumPins, IEnumPins_Impl, IFilterGraph, IMediaFilter_Impl, IMemAllocator, IMemInputPin, IPin, IPin_Impl,
    PINDIR_OUTPUT, State_Paused, State_Running, State_Stopped, ALLOCATOR_PROPERTIES, AMPROPERTY_PIN_CATEGORY,
    FILTER_INFO, FILTER_STATE, PIN_DIRECTION, PIN_INFO, VFW_E_ALREADY_CONNECTED, VFW_E_NOT_CONNECTED, VFW_E_NOT_FOUND,
    VFW_E_NOT_STOPPED, VFW_E_NO_CLOCK, VFW_E_TYPE_NOT_ACCEPTED, VIDEO_STREAM_CONFIG_CAPS,
};
use windows::Win32::Media::IReferenceClock;
use windows::Win32::Media::KernelStreaming::{IKsPropertySet, IKsPropertySet_Impl};
use windows::Win32::Media::MediaFoundation::{
    AMPROPSETID_Pin, CLSID_MemoryAllocator, FORMAT_VideoInfo, MEDIATYPE_Video, AM_MEDIA_TYPE, PIN_CATEGORY_CAPTURE,
    VIDEOINFOHEADER,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemAlloc, CoTaskMemFree, CoUninitialize, IPersist_Impl,
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};

use crate::convert::{black_nv12, scale_nv12, write_layout, PixelLayout};
use crate::registration::{FILTER_CLSID, FRIENDLY_NAME};
use crate::ring_win::SharedRingReader;

const KSPROPERTY_SUPPORT_GET: u32 = 1;
const E_PROP_SET_UNSUPPORTED: HRESULT = HRESULT(0x8007_0492_u32 as i32);
const E_PROP_ID_UNSUPPORTED: HRESULT = HRESULT(0x8007_0490_u32 as i32);
const MAX_SIDE: u32 = 4096;
/// Without a new picture for this long the camera counts as off, and the picture turns black.
const STALE_AFTER: Duration = Duration::from_secs(3);

// ---- Formats ----

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Format {
    layout: PixelLayout,
    width: u32,
    height: u32,
    fps: u32,
}

/// A FourCC media subtype such as NV12: XXXXXXXX-0000-0010-8000-00AA00389B71.
const fn fourcc_guid(code: &[u8; 4]) -> GUID {
    GUID { data1: u32::from_le_bytes(*code), data2: 0, data3: 0x10, data4: [0x80, 0, 0, 0xAA, 0, 0x38, 0x9B, 0x71] }
}

const LAYOUTS: [(PixelLayout, &[u8; 4]); 3] =
    [(PixelLayout::Nv12, b"NV12"), (PixelLayout::I420, b"I420"), (PixelLayout::Yuy2, b"YUY2")];

impl Format {
    fn code(&self) -> &'static [u8; 4] {
        match self.layout {
            PixelLayout::Nv12 => b"NV12",
            PixelLayout::I420 => b"I420",
            PixelLayout::Yuy2 => b"YUY2",
        }
    }

    fn frame_len(&self) -> usize {
        self.layout.frame_len(self.width, self.height)
    }

    fn frame_time(&self) -> i64 {
        10_000_000 / i64::from(self.fps.max(1))
    }

    /// Builds the media type; the format block belongs to whoever receives it.
    fn to_media_type(self) -> Result<AM_MEDIA_TYPE> {
        let size = std::mem::size_of::<VIDEOINFOHEADER>();
        let memory = unsafe { CoTaskMemAlloc(size) };
        if memory.is_null() {
            return Err(E_OUTOFMEMORY.into());
        }
        let frame_len = self.frame_len() as u32;
        let mut info = VIDEOINFOHEADER::default();
        info.dwBitRate = frame_len.saturating_mul(8).saturating_mul(self.fps);
        info.AvgTimePerFrame = self.frame_time();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: self.width as i32,
            biHeight: self.height as i32,
            biPlanes: 1,
            biBitCount: self.layout.bits_per_pixel(),
            biCompression: u32::from_le_bytes(*self.code()),
            biSizeImage: frame_len,
            ..Default::default()
        };
        unsafe { ptr::write(memory.cast::<VIDEOINFOHEADER>(), info) };
        Ok(AM_MEDIA_TYPE {
            majortype: MEDIATYPE_Video,
            subtype: fourcc_guid(self.code()),
            bFixedSizeSamples: BOOL(1),
            bTemporalCompression: BOOL(0),
            lSampleSize: frame_len,
            formattype: FORMAT_VideoInfo,
            pUnk: ManuallyDrop::new(None),
            cbFormat: size as u32,
            pbFormat: memory.cast::<u8>(),
        })
    }

    /// A media type in task memory, as `IAMStreamConfig` and `IEnumMediaTypes` hand out.
    fn to_task_memory(self) -> Result<*mut AM_MEDIA_TYPE> {
        let media_type = self.to_media_type()?;
        let memory = unsafe { CoTaskMemAlloc(std::mem::size_of::<AM_MEDIA_TYPE>()) }.cast::<AM_MEDIA_TYPE>();
        if memory.is_null() {
            free_format(&media_type);
            return Err(E_OUTOFMEMORY.into());
        }
        unsafe { ptr::write(memory, media_type) };
        Ok(memory)
    }

    /// Reads a full video format, or `None` when this camera cannot deliver it.
    fn parse(media_type: &AM_MEDIA_TYPE) -> Option<Self> {
        if media_type.majortype != MEDIATYPE_Video
            || media_type.formattype != FORMAT_VideoInfo
            || media_type.pbFormat.is_null()
            || (media_type.cbFormat as usize) < std::mem::size_of::<VIDEOINFOHEADER>()
        {
            return None;
        }
        let layout = layout_of(&media_type.subtype)?;
        let info = unsafe { ptr::read_unaligned(media_type.pbFormat.cast::<VIDEOINFOHEADER>()) };
        let width = u32::try_from(info.bmiHeader.biWidth).ok()?;
        let height = info.bmiHeader.biHeight.unsigned_abs();
        let valid = |side: u32| (2..=MAX_SIDE).contains(&side) && side % 2 == 0;
        if !valid(width) || !valid(height) {
            return None;
        }
        let fps = if info.AvgTimePerFrame > 0 {
            ((10_000_000 + info.AvgTimePerFrame / 2) / info.AvgTimePerFrame).clamp(1, 60) as u32
        } else {
            30
        };
        Some(Self { layout, width, height, fps })
    }
}

fn layout_of(subtype: &GUID) -> Option<PixelLayout> {
    LAYOUTS.iter().find(|(_, code)| fourcc_guid(code) == *subtype).map(|(layout, _)| *layout)
}

fn free_format(media_type: &AM_MEDIA_TYPE) {
    if !media_type.pbFormat.is_null() {
        unsafe { CoTaskMemFree(Some(media_type.pbFormat.cast::<c_void>())) };
    }
}

/// Every format on offer. The phone's own size comes first, so it is the default.
fn offered_formats() -> Vec<Format> {
    let mut sizes: Vec<(u32, u32, u32)> = Vec::new();
    if let Some(live) = SharedRingReader::open().ok().and_then(|ring| ring.layout().ok()) {
        if live.width <= MAX_SIDE && live.height <= MAX_SIDE {
            sizes.push((live.width, live.height, live.fps.clamp(1, 60)));
        }
    }
    for (width, height) in [(1280, 720), (1920, 1080), (640, 360), (720, 1280), (1080, 1920)] {
        if !sizes.iter().any(|size| (size.0, size.1) == (width, height)) {
            sizes.push((width, height, 30));
        }
    }
    LAYOUTS
        .iter()
        .flat_map(|(layout, _)| {
            sizes.iter().map(|&(width, height, fps)| Format { layout: *layout, width, height, fps })
        })
        .collect()
}

/// The camera's own pin, which every thread may use: its state sits behind a mutex.
#[derive(Clone)]
struct OwnPin(IPin);
unsafe impl Send for OwnPin {}
unsafe impl Sync for OwnPin {}

// ---- State shared by the filter, its pin and the worker ----

struct Connection {
    peer: IPin,
    input: IMemInputPin,
    allocator: IMemAllocator,
    format: Format,
}

struct Inner {
    state: FILTER_STATE,
    /// Not counted, as DirectShow requires: the graph owns the filter and clears this when it lets go.
    graph: *mut c_void,
    /// Not counted: the filter owns its pin. Null once the filter is gone.
    filter: *mut c_void,
    clock: Option<IReferenceClock>,
    run_start: i64,
    chosen: Option<Format>,
    connection: Option<Connection>,
}

// COM objects from the receiving program's graph are free-threaded; the mutex guards the rest.
unsafe impl Send for Inner {}

struct Shared {
    inner: Mutex<Inner>,
    stop: AtomicBool,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Shared {
    fn new() -> Self {
        Self {
            inner: Mutex::new(Inner {
                state: State_Stopped,
                graph: ptr::null_mut(),
                filter: ptr::null_mut(),
                clock: None,
                run_start: 0,
                chosen: None,
                connection: None,
            }),
            stop: AtomicBool::new(true),
            worker: Mutex::new(None),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn start_worker(self: &Arc<Self>) -> Result<()> {
        let mut slot = self.worker.lock().unwrap_or_else(PoisonError::into_inner);
        if slot.is_some() {
            return Ok(());
        }
        let allocator = self.lock().connection.as_ref().map(|connection| connection.allocator.clone());
        let Some(allocator) = allocator else { return Ok(()) };
        unsafe { allocator.Commit()? };
        self.stop.store(false, Ordering::Release);
        let shared = Arc::clone(self);
        *slot = Some(thread::spawn(move || {
            let com = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            deliver(&shared);
            if com.is_ok() {
                unsafe { CoUninitialize() };
            }
        }));
        Ok(())
    }

    fn stop_worker(&self) {
        self.stop.store(true, Ordering::Release);
        // Releases a worker that waits for a free buffer.
        let allocator = self.lock().connection.as_ref().map(|connection| connection.allocator.clone());
        if let Some(allocator) = allocator {
            let _ = unsafe { allocator.Decommit() };
        }
        let handle = self.worker.lock().unwrap_or_else(PoisonError::into_inner).take();
        if let Some(handle) = handle {
            let _ = handle.join();
        }
    }
}

/// Sends pictures at a steady rate until the filter stops.
fn deliver(shared: &Shared) {
    let Some((input, allocator, format)) = shared
        .lock()
        .connection
        .as_ref()
        .map(|connection| (connection.input.clone(), connection.allocator.clone(), connection.format))
    else {
        return;
    };
    let target = (format.width, format.height);
    let interval = Duration::from_nanos(1_000_000_000 / u64::from(format.fps.max(1)));
    let mut ring: Option<SharedRingReader> = None;
    let mut source = Vec::new();
    let mut picture = Vec::new();
    black_nv12(target.0, target.1, &mut picture);
    let mut last_seq = None;
    let mut last_new = Instant::now();
    let mut last_open: Option<Instant> = None;
    let mut first = true;
    let mut next = Instant::now();

    while !shared.stop.load(Ordering::Acquire) {
        if ring.is_none() && last_open.is_none_or(|at| at.elapsed() > Duration::from_millis(300)) {
            last_open = Some(Instant::now());
            ring = SharedRingReader::open().ok();
        }
        match ring.as_ref().and_then(|ring| ring.read(&mut source, last_seq)) {
            Some((layout, seq)) => {
                last_seq = Some(seq);
                last_new = Instant::now();
                scale_nv12(&source, (layout.width, layout.height), target, &mut picture);
            }
            None if last_seq.is_some() && last_new.elapsed() > STALE_AFTER => {
                last_seq = None;
                ring = None;
                black_nv12(target.0, target.1, &mut picture);
            }
            None => {}
        }

        if send(shared, &input, &allocator, &format, &picture, first).is_ok() {
            first = false;
        }

        next += interval;
        let now = Instant::now();
        if next > now {
            thread::sleep(next - now);
        } else {
            next = now;
        }
    }
}

fn send(
    shared: &Shared,
    input: &IMemInputPin,
    allocator: &IMemAllocator,
    format: &Format,
    picture: &[u8],
    first: bool,
) -> Result<()> {
    let mut slot = None;
    unsafe { allocator.GetBuffer(&mut slot, None, None, 0)? };
    let sample = slot.ok_or(E_UNEXPECTED)?;
    let length = format.frame_len();
    unsafe {
        let data = sample.GetPointer()?;
        if data.is_null() || (sample.GetSize() as usize) < length {
            return Err(E_UNEXPECTED.into());
        }
        write_layout(picture, format.width, format.height, format.layout, std::slice::from_raw_parts_mut(data, length));
        sample.SetActualDataLength(length as i32)?;
        sample.SetSyncPoint(true)?;
        sample.SetPreroll(false)?;
        sample.SetDiscontinuity(first)?;
    }
    let timing = {
        let inner = shared.lock();
        if inner.state == State_Running { inner.clock.clone().map(|clock| (clock, inner.run_start)) } else { None }
    };
    match timing.and_then(|(clock, start)| unsafe { clock.GetTime() }.ok().map(|now| (now - start).max(0))) {
        Some(start) => {
            let end = start + format.frame_time();
            unsafe { sample.SetTime(Some(&start), Some(&end))? };
        }
        None => unsafe { sample.SetTime(None, None)? },
    }
    unsafe { input.Receive(&sample) }
}

fn write_wide(dest: &mut [u16; 128], text: &str) {
    for (slot, unit) in dest[..127].iter_mut().zip(text.encode_utf16()) {
        *slot = unit;
    }
}

// ---- Enumerators ----

/// Copies up to `count` items out through the usual `Next(count, items, fetched)` contract.
unsafe fn next_items<T>(
    index: &AtomicUsize,
    count: u32,
    out: *mut T,
    fetched: *mut u32,
    mut item: impl FnMut(usize) -> Option<Result<T>>,
) -> HRESULT {
    if !fetched.is_null() {
        unsafe { *fetched = 0 };
    }
    if out.is_null() || (fetched.is_null() && count != 1) {
        return E_POINTER;
    }
    let mut done = 0;
    while done < count {
        match item(index.load(Ordering::Acquire)) {
            Some(Ok(value)) => {
                unsafe { ptr::write(out.add(done as usize), value) };
                index.fetch_add(1, Ordering::AcqRel);
                done += 1;
            }
            Some(Err(error)) if done == 0 => return error.code(),
            _ => break,
        }
    }
    if !fetched.is_null() {
        unsafe { *fetched = done };
    }
    if done == count { S_OK } else { S_FALSE }
}

#[implement(IEnumMediaTypes)]
struct MediaTypes {
    formats: Vec<Format>,
    index: AtomicUsize,
}

impl IEnumMediaTypes_Impl for MediaTypes_Impl {
    fn Next(&self, count: u32, out: *mut *mut AM_MEDIA_TYPE, fetched: *mut u32) -> HRESULT {
        unsafe { next_items(&self.index, count, out, fetched, |at| self.formats.get(at).map(|f| f.to_task_memory())) }
    }

    fn Skip(&self, count: u32) -> Result<()> {
        self.index.fetch_add(count as usize, Ordering::AcqRel);
        Ok(())
    }

    fn Reset(&self) -> Result<()> {
        self.index.store(0, Ordering::Release);
        Ok(())
    }

    fn Clone(&self) -> Result<IEnumMediaTypes> {
        let index = AtomicUsize::new(self.index.load(Ordering::Acquire));
        Ok(MediaTypes { formats: self.formats.clone(), index }.into())
    }
}

#[implement(IEnumPins)]
struct Pins {
    pin: OwnPin,
    index: AtomicUsize,
}

impl IEnumPins_Impl for Pins_Impl {
    fn Next(&self, count: u32, out: *mut Option<IPin>, fetched: *mut u32) -> HRESULT {
        unsafe { next_items(&self.index, count, out, fetched, |at| (at == 0).then(|| Ok(Some(self.pin.0.clone())))) }
    }

    fn Skip(&self, count: u32) -> Result<()> {
        self.index.fetch_add(count as usize, Ordering::AcqRel);
        Ok(())
    }

    fn Reset(&self) -> Result<()> {
        self.index.store(0, Ordering::Release);
        Ok(())
    }

    fn Clone(&self) -> Result<IEnumPins> {
        let index = AtomicUsize::new(self.index.load(Ordering::Acquire));
        Ok(Pins { pin: self.pin.clone(), index }.into())
    }
}

// ---- Output pin ----

#[implement(IPin, IAMStreamConfig, IKsPropertySet)]
struct CameraPin {
    shared: Arc<Shared>,
}

/// Agrees on buffers with the receiving pin: its own allocator first, then the system's.
fn agree_on_buffers(input: &IMemInputPin, format: &Format) -> Result<IMemAllocator> {
    let wanted = unsafe { input.GetAllocatorRequirements() }.unwrap_or_default();
    let request = ALLOCATOR_PROPERTIES {
        cBuffers: wanted.cBuffers.max(4),
        cbBuffer: wanted.cbBuffer.max(format.frame_len() as i32),
        cbAlign: wanted.cbAlign.max(1),
        cbPrefix: wanted.cbPrefix.max(0),
    };
    let attempt = |allocator: IMemAllocator| -> Result<IMemAllocator> {
        let actual = unsafe { allocator.SetProperties(&request)? };
        if actual.cBuffers < 1 || (actual.cbBuffer as usize) < format.frame_len() {
            return Err(E_OUTOFMEMORY.into());
        }
        unsafe { input.NotifyAllocator(&allocator, false)? };
        Ok(allocator)
    };
    unsafe { input.GetAllocator() }
        .and_then(attempt)
        .or_else(|_| unsafe { CoCreateInstance(&CLSID_MemoryAllocator, None, CLSCTX_INPROC_SERVER) }.and_then(attempt))
}

impl CameraPin_Impl {
    fn connect_with(&self, me: &IPin, peer: &IPin, format: Format) -> Result<()> {
        let media_type = format.to_media_type()?;
        let received = unsafe { peer.ReceiveConnection(me, &media_type) };
        free_format(&media_type);
        received?;
        let agreed = peer
            .cast::<IMemInputPin>()
            .and_then(|input| agree_on_buffers(&input, &format).map(|allocator| (input, allocator)));
        match agreed {
            Ok((input, allocator)) => {
                self.shared.lock().connection = Some(Connection { peer: peer.clone(), input, allocator, format });
                Ok(())
            }
            Err(error) => {
                let _ = unsafe { peer.Disconnect() };
                Err(error)
            }
        }
    }

    fn formats(&self) -> Vec<Format> {
        // A format picked through IAMStreamConfig is the only one offered from then on.
        let chosen = self.shared.lock().chosen;
        chosen.map_or_else(offered_formats, |format| vec![format])
    }
}

impl IPin_Impl for CameraPin_Impl {
    fn Connect(&self, receiver: Ref<'_, IPin>, media_type: *const AM_MEDIA_TYPE) -> Result<()> {
        let peer = receiver.cloned().ok_or(E_POINTER)?;
        {
            let inner = self.shared.lock();
            if inner.connection.is_some() {
                return Err(VFW_E_ALREADY_CONNECTED.into());
            }
            if inner.state != State_Stopped {
                return Err(VFW_E_NOT_STOPPED.into());
            }
        }
        let me: IPin = self.to_object().to_interface();
        let mut formats = self.formats();
        if let Some(wanted) = unsafe { media_type.as_ref() } {
            let any = GUID::zeroed();
            if wanted.majortype != any && wanted.majortype != MEDIATYPE_Video {
                return Err(VFW_E_TYPE_NOT_ACCEPTED.into());
            }
            if wanted.formattype != any && !wanted.pbFormat.is_null() {
                formats = vec![Format::parse(wanted).ok_or(VFW_E_TYPE_NOT_ACCEPTED)?];
            } else if wanted.subtype != any {
                let layout = layout_of(&wanted.subtype).ok_or(VFW_E_TYPE_NOT_ACCEPTED)?;
                formats.retain(|format| format.layout == layout);
            }
        }
        if formats.into_iter().any(|format| self.connect_with(&me, &peer, format).is_ok()) {
            Ok(())
        } else {
            Err(VFW_E_TYPE_NOT_ACCEPTED.into())
        }
    }

    fn ReceiveConnection(&self, _connector: Ref<'_, IPin>, _media_type: *const AM_MEDIA_TYPE) -> Result<()> {
        Err(E_UNEXPECTED.into())
    }

    fn Disconnect(&self) -> Result<()> {
        if self.shared.lock().state != State_Stopped {
            return Err(VFW_E_NOT_STOPPED.into());
        }
        // Released after the lock: letting go of the other pin may call back into this one.
        let connection = self.shared.lock().connection.take();
        drop(connection);
        Ok(())
    }

    fn ConnectedTo(&self) -> Result<IPin> {
        let peer = self.shared.lock().connection.as_ref().map(|connection| connection.peer.clone());
        peer.ok_or_else(|| VFW_E_NOT_CONNECTED.into())
    }

    fn ConnectionMediaType(&self, out: *mut AM_MEDIA_TYPE) -> Result<()> {
        if out.is_null() {
            return Err(E_POINTER.into());
        }
        let format = self.shared.lock().connection.as_ref().map(|connection| connection.format);
        let Some(format) = format else {
            unsafe { ptr::write_bytes(out, 0, 1) };
            return Err(VFW_E_NOT_CONNECTED.into());
        };
        unsafe { ptr::write(out, format.to_media_type()?) };
        Ok(())
    }

    fn QueryPinInfo(&self, out: *mut PIN_INFO) -> Result<()> {
        if out.is_null() {
            return Err(E_POINTER.into());
        }
        // Callers release this filter without checking it, so it must be the real one.
        let filter = {
            let inner = self.shared.lock();
            unsafe { IBaseFilter::from_raw_borrowed(&inner.filter) }.cloned()
        };
        let filter = filter.ok_or(E_UNEXPECTED)?;
        let mut info = PIN_INFO { pFilter: ManuallyDrop::new(Some(filter)), dir: PINDIR_OUTPUT, achName: [0; 128] };
        write_wide(&mut info.achName, "Output");
        unsafe { ptr::write(out, info) };
        Ok(())
    }

    fn QueryDirection(&self) -> Result<PIN_DIRECTION> {
        Ok(PINDIR_OUTPUT)
    }

    fn QueryId(&self) -> Result<PWSTR> {
        let text: Vec<u16> = "Output\0".encode_utf16().collect();
        let memory = unsafe { CoTaskMemAlloc(text.len() * 2) }.cast::<u16>();
        if memory.is_null() {
            return Err(E_OUTOFMEMORY.into());
        }
        unsafe { ptr::copy_nonoverlapping(text.as_ptr(), memory, text.len()) };
        Ok(PWSTR(memory))
    }

    fn QueryAccept(&self, media_type: *const AM_MEDIA_TYPE) -> HRESULT {
        let Some(format) = unsafe { media_type.as_ref() }.and_then(Format::parse) else { return S_FALSE };
        // While connected the format is fixed: a renderer must not switch it mid-stream.
        match self.shared.lock().connection.as_ref() {
            Some(connection) if connection.format != format => S_FALSE,
            _ => S_OK,
        }
    }

    fn EnumMediaTypes(&self) -> Result<IEnumMediaTypes> {
        Ok(MediaTypes { formats: self.formats(), index: AtomicUsize::new(0) }.into())
    }

    fn QueryInternalConnections(&self, _pins: windows::core::OutRef<'_, IPin>, _count: *mut u32) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn EndOfStream(&self) -> Result<()> {
        Err(E_UNEXPECTED.into())
    }

    fn BeginFlush(&self) -> Result<()> {
        Err(E_UNEXPECTED.into())
    }

    fn EndFlush(&self) -> Result<()> {
        Err(E_UNEXPECTED.into())
    }

    fn NewSegment(&self, _start: i64, _stop: i64, _rate: f64) -> Result<()> {
        Ok(())
    }
}

impl IAMStreamConfig_Impl for CameraPin_Impl {
    fn SetFormat(&self, media_type: *const AM_MEDIA_TYPE) -> Result<()> {
        let format = match unsafe { media_type.as_ref() } {
            None => None,
            Some(wanted) => Some(Format::parse(wanted).ok_or(VFW_E_TYPE_NOT_ACCEPTED)?),
        };
        let mut inner = self.shared.lock();
        if inner.connection.as_ref().is_some_and(|connection| Some(connection.format) != format) {
            return Err(VFW_E_ALREADY_CONNECTED.into());
        }
        inner.chosen = format;
        Ok(())
    }

    fn GetFormat(&self) -> Result<*mut AM_MEDIA_TYPE> {
        let connected = self.shared.lock().connection.as_ref().map(|connection| connection.format);
        connected.or_else(|| self.formats().first().copied()).ok_or(E_UNEXPECTED)?.to_task_memory()
    }

    fn GetNumberOfCapabilities(&self, count: *mut i32, size: *mut i32) -> Result<()> {
        if count.is_null() || size.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe {
            *count = offered_formats().len() as i32;
            *size = std::mem::size_of::<VIDEO_STREAM_CONFIG_CAPS>() as i32;
        }
        Ok(())
    }

    fn GetStreamCaps(&self, index: i32, media_type: *mut *mut AM_MEDIA_TYPE, caps: *mut u8) -> Result<()> {
        if media_type.is_null() || caps.is_null() {
            return Err(E_POINTER.into());
        }
        let format = usize::try_from(index).ok().and_then(|at| offered_formats().get(at).copied()).ok_or(E_INVALIDARG)?;
        let size = SIZE { cx: format.width as i32, cy: format.height as i32 };
        let bits = (format.frame_len() as i32).saturating_mul(8).saturating_mul(format.fps as i32);
        let values = VIDEO_STREAM_CONFIG_CAPS {
            guid: FORMAT_VideoInfo,
            InputSize: size,
            MinCroppingSize: size,
            MaxCroppingSize: size,
            CropGranularityX: 2,
            CropGranularityY: 2,
            CropAlignX: 2,
            CropAlignY: 2,
            MinOutputSize: size,
            MaxOutputSize: size,
            OutputGranularityX: 2,
            OutputGranularityY: 2,
            MinFrameInterval: format.frame_time(),
            MaxFrameInterval: format.frame_time(),
            MinBitsPerSecond: bits,
            MaxBitsPerSecond: bits,
            ..Default::default()
        };
        unsafe {
            *media_type = format.to_task_memory()?;
            ptr::write_unaligned(caps.cast::<VIDEO_STREAM_CONFIG_CAPS>(), values);
        }
        Ok(())
    }
}

/// Programs look for the pin whose category is "capture"; without this many skip the camera.
impl IKsPropertySet_Impl for CameraPin_Impl {
    fn Set(&self, _set: *const GUID, _id: u32, _i: *const c_void, _il: u32, _d: *const c_void, _dl: u32) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn Get(
        &self,
        set: *const GUID,
        id: u32,
        _instance: *const c_void,
        _instance_len: u32,
        data: *mut c_void,
        data_len: u32,
        returned: *mut u32,
    ) -> Result<()> {
        self.QuerySupported(set, id)?;
        let size = std::mem::size_of::<GUID>() as u32;
        if data.is_null() && returned.is_null() {
            return Err(E_POINTER.into());
        }
        if !returned.is_null() {
            unsafe { *returned = size };
        }
        if data.is_null() {
            return Ok(());
        }
        if data_len < size {
            return Err(E_UNEXPECTED.into());
        }
        unsafe { ptr::write_unaligned(data.cast::<GUID>(), PIN_CATEGORY_CAPTURE) };
        Ok(())
    }

    fn QuerySupported(&self, set: *const GUID, id: u32) -> Result<u32> {
        if unsafe { set.as_ref() } != Some(&AMPROPSETID_Pin) {
            return Err(E_PROP_SET_UNSUPPORTED.into());
        }
        if id != AMPROPERTY_PIN_CATEGORY.0 as u32 {
            return Err(E_PROP_ID_UNSUPPORTED.into());
        }
        Ok(KSPROPERTY_SUPPORT_GET)
    }
}

// ---- Source filter ----

#[implement(IBaseFilter)]
struct CameraFilter {
    shared: Arc<Shared>,
    pin: OwnPin,
}

impl Drop for CameraFilter {
    fn drop(&mut self) {
        self.shared.stop_worker();
        let mut inner = self.shared.lock();
        inner.filter = ptr::null_mut();
        inner.graph = ptr::null_mut();
    }
}

impl IPersist_Impl for CameraFilter_Impl {
    fn GetClassID(&self) -> Result<GUID> {
        Ok(FILTER_CLSID)
    }
}

impl IMediaFilter_Impl for CameraFilter_Impl {
    fn Stop(&self) -> Result<()> {
        self.shared.stop_worker();
        self.shared.lock().state = State_Stopped;
        Ok(())
    }

    fn Pause(&self) -> Result<()> {
        self.shared.start_worker()?;
        self.shared.lock().state = State_Paused;
        Ok(())
    }

    fn Run(&self, start: i64) -> Result<()> {
        self.shared.start_worker()?;
        let mut inner = self.shared.lock();
        inner.run_start = start;
        inner.state = State_Running;
        Ok(())
    }

    fn GetState(&self, _timeout: u32) -> Result<FILTER_STATE> {
        Ok(self.shared.lock().state)
    }

    fn SetSyncSource(&self, clock: Ref<'_, IReferenceClock>) -> Result<()> {
        let previous = std::mem::replace(&mut self.shared.lock().clock, clock.cloned());
        drop(previous);
        Ok(())
    }

    fn GetSyncSource(&self) -> Result<IReferenceClock> {
        self.shared.lock().clock.clone().ok_or_else(|| VFW_E_NO_CLOCK.into())
    }
}

impl IBaseFilter_Impl for CameraFilter_Impl {
    fn EnumPins(&self) -> Result<IEnumPins> {
        Ok(Pins { pin: self.pin.clone(), index: AtomicUsize::new(0) }.into())
    }

    fn FindPin(&self, id: &PCWSTR) -> Result<IPin> {
        if !id.is_null() && unsafe { id.to_string() }.is_ok_and(|id| id == "Output") {
            Ok(self.pin.0.clone())
        } else {
            Err(VFW_E_NOT_FOUND.into())
        }
    }

    fn QueryFilterInfo(&self, out: *mut FILTER_INFO) -> Result<()> {
        if out.is_null() {
            return Err(E_POINTER.into());
        }
        let graph = {
            let inner = self.shared.lock();
            unsafe { IFilterGraph::from_raw_borrowed(&inner.graph) }.cloned()
        };
        let mut info = FILTER_INFO { achName: [0; 128], pGraph: ManuallyDrop::new(graph) };
        write_wide(&mut info.achName, FRIENDLY_NAME);
        unsafe { ptr::write(out, info) };
        Ok(())
    }

    fn JoinFilterGraph(&self, graph: Ref<'_, IFilterGraph>, _name: &PCWSTR) -> Result<()> {
        self.shared.lock().graph = graph.as_ref().map_or(ptr::null_mut(), Interface::as_raw);
        Ok(())
    }

    fn QueryVendorInfo(&self) -> Result<PWSTR> {
        Err(E_NOTIMPL.into())
    }
}

/// Creates the camera filter for COM activation.
pub fn create_filter() -> Result<IBaseFilter> {
    let shared = Arc::new(Shared::new());
    let pin: IPin = CameraPin { shared: Arc::clone(&shared) }.into();
    let filter: IBaseFilter = CameraFilter { shared: Arc::clone(&shared), pin: OwnPin(pin) }.into();
    shared.lock().filter = filter.as_raw();
    Ok(filter)
}
