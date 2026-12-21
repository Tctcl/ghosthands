//! DirectShow virtual camera source filter (Windows 10 compatibility backend).
//!
//! The filter DLL is loaded into the consuming application's process. Its one
//! output pin enumerates NV12 and a worker thread reads the newest complete
//! frame from the helper's named shared-memory ring, wraps it in an
//! `IMediaSample` and pushes it to the connected input pin.

use std::mem::ManuallyDrop;
use std::ptr;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use windows::core::{implement, BOOL, Error, HRESULT, Interface, Ref, Result, PCWSTR, PWSTR};
use windows::Win32::Foundation::{E_FAIL, E_NOTIMPL, E_POINTER, S_FALSE, S_OK};
use windows::Win32::Graphics::Gdi::BITMAPINFOHEADER;
use windows::Win32::Media::DirectShow::{
    FILTER_INFO, FILTER_STATE, IBaseFilter, IBaseFilter_Impl, IEnumMediaTypes, IEnumMediaTypes_Impl, IEnumPins,
    IEnumPins_Impl, IFilterGraph, IMediaFilter_Impl, IMediaSample, IMediaSample_Impl, IMemInputPin, IPin, IPin_Impl,
    PIN_DIRECTION, PIN_INFO, PINDIR_OUTPUT, State_Paused, State_Running, State_Stopped, VFW_E_NOT_CONNECTED,
    VFW_E_NOT_FOUND,
};
use windows::Win32::Media::MediaFoundation::{
    AM_MEDIA_TYPE, FORMAT_VideoInfo, MEDIASUBTYPE_NV12, MEDIATYPE_Video, VIDEOINFOHEADER,
};
use windows::Win32::System::Com::{CoTaskMemAlloc, IPersist_Impl};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;

use crate::ring::RingLayout;
use crate::ring_win::SharedRingReader;
use crate::registration::FILTER_CLSID;

struct SendPin(IPin);
unsafe impl Send for SendPin {}
unsafe impl Sync for SendPin {}
impl Clone for SendPin {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

struct SendGraph(IFilterGraph);
unsafe impl Send for SendGraph {}
unsafe impl Sync for SendGraph {}

struct FilterShared {
    state: Mutex<FILTER_STATE>,
    graph: Mutex<Option<SendGraph>>,
    connected: Mutex<Option<SendPin>>,
    stop: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl FilterShared {
    fn new() -> Self {
        Self {
            state: Mutex::new(State_Stopped),
            graph: Mutex::new(None),
            connected: Mutex::new(None),
            stop: Arc::new(AtomicBool::new(true)),
            worker: Mutex::new(None),
        }
    }

    fn stop_worker(&self) {
        self.stop.store(true, Ordering::Release);
        let handle = self.worker.lock().ok().and_then(|mut slot| slot.take());
        if let Some(handle) = handle {
            let _ = handle.join();
        }
    }
}

fn default_layout() -> RingLayout {
    RingLayout::new(1280, 720, 30).unwrap_or_else(|_| RingLayout {
        width: 1280,
        height: 720,
        fps: 30,
        frame_len: 1_382_400,
        slot_count: 4,
        slot_stride: 1_382_400usize.div_ceil(64) * 64,
    })
}

fn current_layout(shared: &Arc<FilterShared>) -> RingLayout {
    // The ring header carries the live format; until it exists, use 1280 x 720 at 30 fps.
    if let Ok(ring) = SharedRingReader::open() {
        return ring.layout().clone();
    }
    let _ = shared;
    default_layout()
}

fn write_wide(dest: &mut [u16; 128], text: &str) {
    let units: Vec<u16> = text.encode_utf16().take(dest.len().saturating_sub(1)).collect();
    dest[..units.len()].copy_from_slice(&units);
}

/// Fills a caller-owned AM_MEDIA_TYPE with an NV12 VIDEOINFOHEADER.
unsafe fn fill_nv12_media_type(dest: *mut AM_MEDIA_TYPE, width: u32, height: u32, fps: u32) -> Result<()> {
    if dest.is_null() {
        return Err(E_POINTER.into());
    }
    let header_size = std::mem::size_of::<VIDEOINFOHEADER>();
    let memory = unsafe { CoTaskMemAlloc(header_size) };
    if memory.is_null() {
        return Err(E_FAIL.into());
    }
    let header = memory.cast::<VIDEOINFOHEADER>();
    let frame_len = ((u64::from(width) * u64::from(height) * 3) / 2) as u32;
    let mut info = VIDEOINFOHEADER::default();
    info.AvgTimePerFrame = 10_000_000 / i64::from(fps.max(1));
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: width as i32,
        biHeight: height as i32,
        biPlanes: 1,
        biBitCount: 12,
        biCompression: u32::from_le_bytes(*b"NV12"),
        biSizeImage: frame_len,
        ..Default::default()
    };
    unsafe {
        ptr::write(header, info);
        ptr::write(
            dest,
            AM_MEDIA_TYPE {
                majortype: MEDIATYPE_Video,
                subtype: MEDIASUBTYPE_NV12,
                bFixedSizeSamples: BOOL(1),
                bTemporalCompression: BOOL(0),
                lSampleSize: frame_len,
                formattype: FORMAT_VideoInfo,
                pUnk: ManuallyDrop::new(None),
                cbFormat: header_size as u32,
                pbFormat: memory.cast::<u8>(),
            },
        );
    }
    Ok(())
}

fn accepts_nv12(pmt: *const AM_MEDIA_TYPE) -> bool {
    if pmt.is_null() {
        return true;
    }
    let media_type = unsafe { &*pmt };
    media_type.majortype == MEDIATYPE_Video && media_type.subtype == MEDIASUBTYPE_NV12
}

fn pcwstr_eq(value: &PCWSTR, expected: &str) -> bool {
    if value.0.is_null() {
        return false;
    }
    let mut units = expected.encode_utf16();
    let mut pointer = value.0;
    unsafe {
        for unit in units.by_ref() {
            if *pointer != unit {
                return false;
            }
            pointer = pointer.add(1);
        }
        *pointer == 0
    }
}

fn spawn_filter_worker(shared: &Arc<FilterShared>) {
    shared.stop.store(false, Ordering::Release);
    let state = Arc::clone(shared);
    let handle = thread::spawn(move || {
        let mut ring: Option<Arc<SharedRingReader>> = None;
        let mut frame = Vec::new();
        let mut last_seq = 0u64;
        while !state.stop.load(Ordering::Acquire) {
            if ring.is_none() {
                if let Ok(opened) = SharedRingReader::open() {
                    ring = Some(Arc::new(opened));
                }
            }
            let Some(active) = ring.as_ref() else {
                thread::sleep(Duration::from_millis(50));
                continue;
            };
            let fps = active.layout().fps.max(1);
            if let Some(seq) = active.read_latest(&mut frame) {
                if seq != last_seq {
                    last_seq = seq;
                    let peer = state.connected.lock().ok().and_then(|slot| slot.as_ref().map(|pin| pin.0.clone()));
                    if let Some(pin) = peer {
                        if let Ok(input) = pin.cast::<IMemInputPin>() {
                            let sample_impl = CameraSample::new(frame.clone());
                            let sample: IMediaSample = sample_impl.into();
                            unsafe {
                                let _ = input.Receive(&sample);
                            }
                        }
                    }
                }
            }
            thread::sleep(Duration::from_millis(1_000 / u64::from(fps)));
        }
    });
    if let Ok(mut slot) = shared.worker.lock() {
        *slot = Some(handle);
    }
}

// ---- IMediaSample that owns one NV12 frame ----

#[implement(IMediaSample)]
struct CameraSample {
    data: Vec<u8>,
    time: Mutex<(i64, i64)>,
    media_time: Mutex<(i64, i64)>,
    sync: AtomicBool,
    preroll: AtomicBool,
    discontinuity: AtomicBool,
}

impl CameraSample {
    fn new(data: Vec<u8>) -> Self {
        Self {
            data,
            time: Mutex::new((0, 0)),
            media_time: Mutex::new((-1, -1)),
            sync: AtomicBool::new(true),
            preroll: AtomicBool::new(false),
            discontinuity: AtomicBool::new(false),
        }
    }
}

impl IMediaSample_Impl for CameraSample_Impl {
    fn GetPointer(&self) -> Result<*mut u8> {
        Ok(self.data.as_ptr() as *mut u8)
    }

    fn GetSize(&self) -> i32 {
        self.data.len() as i32
    }

    fn GetTime(&self, ptimestart: *mut i64, ptimeend: *mut i64) -> Result<()> {
        if ptimestart.is_null() || ptimeend.is_null() {
            return Err(E_POINTER.into());
        }
        let (start, end) = self.time.lock().map(|guard| *guard).map_err(|_| Error::from(E_FAIL))?;
        unsafe {
            *ptimestart = start;
            *ptimeend = end;
        }
        Ok(())
    }

    fn SetTime(&self, ptimestart: *const i64, ptimeend: *const i64) -> Result<()> {
        if ptimestart.is_null() || ptimeend.is_null() {
            return Err(E_POINTER.into());
        }
        let values = unsafe { (*ptimestart, *ptimeend) };
        if let Ok(mut guard) = self.time.lock() {
            *guard = values;
        }
        Ok(())
    }

    fn IsSyncPoint(&self) -> HRESULT {
        if self.sync.load(Ordering::Acquire) {
            S_OK
        } else {
            S_FALSE
        }
    }

    fn SetSyncPoint(&self, bissyncpoint: BOOL) -> Result<()> {
        self.sync.store(bissyncpoint.as_bool(), Ordering::Release);
        Ok(())
    }

    fn IsPreroll(&self) -> HRESULT {
        if self.preroll.load(Ordering::Acquire) {
            S_OK
        } else {
            S_FALSE
        }
    }

    fn SetPreroll(&self, bispreroll: BOOL) -> Result<()> {
        self.preroll.store(bispreroll.as_bool(), Ordering::Release);
        Ok(())
    }

    fn GetActualDataLength(&self) -> i32 {
        self.data.len() as i32
    }

    fn SetActualDataLength(&self, _length: i32) -> Result<()> {
        Ok(())
    }

    fn GetMediaType(&self) -> Result<*mut AM_MEDIA_TYPE> {
        Err(E_NOTIMPL.into())
    }

    fn SetMediaType(&self, _pmediatype: *const AM_MEDIA_TYPE) -> Result<()> {
        Ok(())
    }

    fn IsDiscontinuity(&self) -> HRESULT {
        if self.discontinuity.load(Ordering::Acquire) {
            S_OK
        } else {
            S_FALSE
        }
    }

    fn SetDiscontinuity(&self, bdiscontinuity: BOOL) -> Result<()> {
        self.discontinuity.store(bdiscontinuity.as_bool(), Ordering::Release);
        Ok(())
    }

    fn GetMediaTime(&self, ptimestart: *mut i64, ptimeend: *mut i64) -> Result<()> {
        if ptimestart.is_null() || ptimeend.is_null() {
            return Err(E_POINTER.into());
        }
        let (start, end) = self.media_time.lock().map(|guard| *guard).map_err(|_| Error::from(E_FAIL))?;
        unsafe {
            *ptimestart = start;
            *ptimeend = end;
        }
        Ok(())
    }

    fn SetMediaTime(&self, ptimestart: *const i64, ptimeend: *const i64) -> Result<()> {
        if ptimestart.is_null() || ptimeend.is_null() {
            return Err(E_POINTER.into());
        }
        let values = unsafe { (*ptimestart, *ptimeend) };
        if let Ok(mut guard) = self.media_time.lock() {
            *guard = values;
        }
        Ok(())
    }
}

// ---- Enumerators ----

#[implement(IEnumMediaTypes)]
struct MediaTypesEnumerator {
    width: u32,
    height: u32,
    fps: u32,
    index: AtomicUsize,
}

impl IEnumMediaTypes_Impl for MediaTypesEnumerator_Impl {
    fn Next(
        &self,
        cmediatypes: u32,
        ppmediatypes: *mut *mut AM_MEDIA_TYPE,
        pcfetched: *mut u32,
    ) -> HRESULT {
        unsafe {
            if !pcfetched.is_null() {
                *pcfetched = 0;
            }
        }
        if cmediatypes == 0 || self.index.load(Ordering::Acquire) >= 1 {
            return S_FALSE;
        }
        if ppmediatypes.is_null() {
            return E_POINTER;
        }
        let memory = unsafe { CoTaskMemAlloc(std::mem::size_of::<AM_MEDIA_TYPE>()) }.cast::<AM_MEDIA_TYPE>();
        if memory.is_null() {
            return E_FAIL;
        }
        if unsafe { fill_nv12_media_type(memory, self.width, self.height, self.fps) }.is_err() {
            return E_FAIL;
        }
        unsafe {
            *ppmediatypes = memory;
            if !pcfetched.is_null() {
                *pcfetched = 1;
            }
        }
        self.index.store(1, Ordering::Release);
        S_OK
    }

    fn Skip(&self, cmediatypes: u32) -> Result<()> {
        let next = self.index.load(Ordering::Acquire).saturating_add(cmediatypes as usize);
        self.index.store(next.min(1), Ordering::Release);
        Ok(())
    }

    fn Reset(&self) -> Result<()> {
        self.index.store(0, Ordering::Release);
        Ok(())
    }

    fn Clone(&self) -> Result<IEnumMediaTypes> {
        let clone = MediaTypesEnumerator {
            width: self.width,
            height: self.height,
            fps: self.fps,
            index: AtomicUsize::new(self.index.load(Ordering::Acquire)),
        };
        Ok(clone.into())
    }
}

#[implement(IEnumPins)]
struct PinsEnumerator {
    pins: Vec<SendPin>,
    index: AtomicUsize,
}

impl IEnumPins_Impl for PinsEnumerator_Impl {
    fn Next(&self, cpins: u32, pppins: *mut Option<IPin>, pcfetched: *mut u32) -> HRESULT {
        unsafe {
            if !pcfetched.is_null() {
                *pcfetched = 0;
            }
        }
        if cpins == 0 || self.index.load(Ordering::Acquire) >= self.pins.len() {
            return S_FALSE;
        }
        if pppins.is_null() {
            return E_POINTER;
        }
        let current = self.index.load(Ordering::Acquire);
        let Some(pin) = self.pins.get(current) else {
            return S_FALSE;
        };
        unsafe {
            ptr::write(pppins, Some(pin.0.clone()));
            if !pcfetched.is_null() {
                *pcfetched = 1;
            }
        }
        self.index.store(current + 1, Ordering::Release);
        S_OK
    }

    fn Skip(&self, cpins: u32) -> Result<()> {
        let next = self.index.load(Ordering::Acquire).saturating_add(cpins as usize);
        self.index.store(next.min(self.pins.len()), Ordering::Release);
        Ok(())
    }

    fn Reset(&self) -> Result<()> {
        self.index.store(0, Ordering::Release);
        Ok(())
    }

    fn Clone(&self) -> Result<IEnumPins> {
        let clone = PinsEnumerator {
            pins: self.pins.clone(),
            index: AtomicUsize::new(self.index.load(Ordering::Acquire)),
        };
        Ok(clone.into())
    }
}

// ---- Output pin ----

#[implement(IPin)]
struct CameraPin {
    shared: Arc<FilterShared>,
}

impl IPin_Impl for CameraPin_Impl {
    fn Connect(&self, preceivepin: Ref<'_, IPin>, pmt: *const AM_MEDIA_TYPE) -> Result<()> {
        if !accepts_nv12(pmt) {
            return Err(E_FAIL.into());
        }
        let peer = preceivepin.cloned().ok_or_else(Error::empty)?;
        if let Ok(mut slot) = self.shared.connected.lock() {
            *slot = Some(SendPin(peer));
        }
        Ok(())
    }

    fn ReceiveConnection(&self, _pconnector: Ref<'_, IPin>, _pmt: *const AM_MEDIA_TYPE) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn Disconnect(&self) -> Result<()> {
        if let Ok(mut slot) = self.shared.connected.lock() {
            *slot = None;
        }
        Ok(())
    }

    fn ConnectedTo(&self) -> Result<IPin> {
        let pin = self
            .shared
            .connected
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().map(|pin| pin.0.clone()))
            .ok_or_else(|| Error::from(VFW_E_NOT_CONNECTED))?;
        Ok(pin)
    }

    fn ConnectionMediaType(&self, pmt: *mut AM_MEDIA_TYPE) -> Result<()> {
        let layout = current_layout(&self.shared);
        unsafe { fill_nv12_media_type(pmt, layout.width, layout.height, layout.fps) }
    }

    fn QueryPinInfo(&self, pinfo: *mut PIN_INFO) -> Result<()> {
        if pinfo.is_null() {
            return Err(E_POINTER.into());
        }
        let mut info = PIN_INFO {
            pFilter: ManuallyDrop::new(None),
            dir: PINDIR_OUTPUT,
            achName: [0; 128],
        };
        write_wide(&mut info.achName, "Output");
        unsafe {
            ptr::write(pinfo, info);
        }
        Ok(())
    }

    fn QueryDirection(&self) -> Result<PIN_DIRECTION> {
        Ok(PINDIR_OUTPUT)
    }

    fn QueryId(&self) -> Result<PWSTR> {
        let text: Vec<u16> = "Output".encode_utf16().chain(std::iter::once(0)).collect();
        let memory = unsafe { CoTaskMemAlloc(text.len() * 2) };
        if memory.is_null() {
            return Err(E_FAIL.into());
        }
        let out = memory.cast::<u16>();
        unsafe {
            ptr::copy_nonoverlapping(text.as_ptr(), out, text.len());
        }
        Ok(PWSTR(out))
    }

    fn QueryAccept(&self, pmt: *const AM_MEDIA_TYPE) -> HRESULT {
        if accepts_nv12(pmt) {
            S_OK
        } else {
            E_FAIL
        }
    }

    fn EnumMediaTypes(&self) -> Result<IEnumMediaTypes> {
        let layout = current_layout(&self.shared);
        let enumerator = MediaTypesEnumerator {
            width: layout.width,
            height: layout.height,
            fps: layout.fps,
            index: AtomicUsize::new(0),
        };
        Ok(enumerator.into())
    }

    fn QueryInternalConnections(&self, _appin: windows::core::OutRef<'_, IPin>, _npin: *mut u32) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn EndOfStream(&self) -> Result<()> {
        Ok(())
    }

    fn BeginFlush(&self) -> Result<()> {
        Ok(())
    }

    fn EndFlush(&self) -> Result<()> {
        Ok(())
    }

    fn NewSegment(&self, _tstart: i64, _tstop: i64, _drate: f64) -> Result<()> {
        Ok(())
    }
}

// ---- Source filter ----

#[implement(IBaseFilter)]
struct CameraFilter {
    shared: Arc<FilterShared>,
    pin: SendPin,
}

impl CameraFilter {
    fn new() -> Self {
        let shared = Arc::new(FilterShared::new());
        let pin_impl = CameraPin { shared: Arc::clone(&shared) };
        let pin: IPin = pin_impl.into();
        Self { shared, pin: SendPin(pin) }
    }
}

impl Drop for CameraFilter {
    fn drop(&mut self) {
        self.shared.stop_worker();
    }
}

impl IPersist_Impl for CameraFilter_Impl {
    fn GetClassID(&self) -> Result<windows::core::GUID> {
        Ok(FILTER_CLSID)
    }
}

impl IMediaFilter_Impl for CameraFilter_Impl {
    fn Stop(&self) -> Result<()> {
        self.shared.stop_worker();
        if let Ok(mut state) = self.shared.state.lock() {
            *state = State_Stopped;
        }
        Ok(())
    }

    fn Pause(&self) -> Result<()> {
        if let Ok(mut state) = self.shared.state.lock() {
            *state = State_Paused;
        }
        Ok(())
    }

    fn Run(&self, _tstart: i64) -> Result<()> {
        self.shared.stop_worker();
        if let Ok(mut state) = self.shared.state.lock() {
            *state = State_Running;
        }
        spawn_filter_worker(&self.shared);
        Ok(())
    }

    fn GetState(&self, _dwmillisecstimeout: u32) -> Result<FILTER_STATE> {
        let state = self.shared.state.lock().map(|guard| *guard).map_err(|_| Error::from(E_FAIL))?;
        Ok(state)
    }

    fn SetSyncSource(&self, _pclock: Ref<'_, windows::Win32::Media::IReferenceClock>) -> Result<()> {
        Ok(())
    }

    fn GetSyncSource(&self) -> Result<windows::Win32::Media::IReferenceClock> {
        Err(E_NOTIMPL.into())
    }
}

impl IBaseFilter_Impl for CameraFilter_Impl {
    fn EnumPins(&self) -> Result<IEnumPins> {
        let enumerator = PinsEnumerator {
            pins: vec![SendPin(self.pin.0.clone())],
            index: AtomicUsize::new(0),
        };
        Ok(enumerator.into())
    }

    fn FindPin(&self, id: &PCWSTR) -> Result<IPin> {
        if pcwstr_eq(id, "Output") {
            Ok(self.pin.0.clone())
        } else {
            Err(VFW_E_NOT_FOUND.into())
        }
    }

    fn QueryFilterInfo(&self, pinfo: *mut FILTER_INFO) -> Result<()> {
        if pinfo.is_null() {
            return Err(E_POINTER.into());
        }
        let graph = self.shared.graph.lock().ok().and_then(|slot| slot.as_ref().map(|g| g.0.clone()));
        let mut info = FILTER_INFO {
            achName: [0; 128],
            pGraph: ManuallyDrop::new(graph),
        };
        write_wide(&mut info.achName, "Ghosthands Camera");
        unsafe {
            ptr::write(pinfo, info);
        }
        Ok(())
    }

    fn JoinFilterGraph(&self, pgraph: Ref<'_, IFilterGraph>, _pname: &PCWSTR) -> Result<()> {
        if let Ok(mut slot) = self.shared.graph.lock() {
            *slot = pgraph.cloned().map(SendGraph);
        }
        Ok(())
    }

    fn QueryVendorInfo(&self) -> Result<PWSTR> {
        Err(E_NOTIMPL.into())
    }
}

/// Creates the DirectShow virtual camera filter for COM activation.
pub fn create_filter() -> Result<IBaseFilter> {
    let filter = CameraFilter::new();
    let filter: IBaseFilter = filter.into();
    Ok(filter)
}

// Keep the PROPVARIANT import used by generated signatures on older feature sets.
#[allow(dead_code)]
fn _propvariant(_: Option<PROPVARIANT>) {}
