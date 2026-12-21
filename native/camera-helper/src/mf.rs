//! Media Foundation virtual camera media source (Windows 11, `MFCreateVirtualCamera`).
//!
//! The source DLL runs inside the Windows Camera Frame Server process. It reads
//! the newest complete NV12 frame from the named shared-memory ring that the
//! helper fills from stdin, wraps it in an `IMFSample` and queues it as a
//! `MEMediaSample` event on the stream.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use windows::core::{implement, Error, Interface, Ref, Result, GUID, PCWSTR};
use windows::Win32::Foundation::E_NOTIMPL;
use windows::Win32::Media::MediaFoundation::{
    IMFAsyncCallback, IMFAsyncResult, IMFMediaEvent, IMFMediaEventGenerator_Impl, IMFMediaEventQueue, IMFMediaSource,
    IMFMediaSource_Impl, IMFMediaStream, IMFMediaStream_Impl, IMFPresentationDescriptor, IMFSample, IMFStreamDescriptor,
    MFMediaType_Video, MFVideoFormat_NV12, MFVideoInterlace_Progressive, MF_MT_ALL_SAMPLES_INDEPENDENT,
    MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MFCreateEventQueue,
    MFCreateMediaType, MFCreateMemoryBuffer, MFCreatePresentationDescriptor, MFCreateSample, MFCreateStreamDescriptor,
    MEMediaSample, MENewStream, MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS, MEStreamStarted, MEStreamStopped,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;

use crate::ring::RingLayout;
use crate::ring_win::SharedRingReader;

struct SendQueue(IMFMediaEventQueue);
unsafe impl Send for SendQueue {}
unsafe impl Sync for SendQueue {}
impl Clone for SendQueue {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl SendQueue {
    unsafe fn queue_sample(&self, sample: &windows::core::IUnknown) {
        unsafe {
            let _ = self.0.QueueEventParamUnk(
                MEMediaSample.0 as u32,
                &zero_guid(),
                windows::Win32::Foundation::S_OK,
                sample,
            );
        }
    }

    unsafe fn queue_unknown(&self, event_type: u32, value: &windows::core::IUnknown) {
        unsafe {
            let _ = self.0.QueueEventParamUnk(
                event_type,
                &zero_guid(),
                windows::Win32::Foundation::S_OK,
                value,
            );
        }
    }
}

struct SendStream(IMFMediaStream);
unsafe impl Send for SendStream {}
unsafe impl Sync for SendStream {}

struct SendStreamDescriptor(IMFStreamDescriptor);
unsafe impl Send for SendStreamDescriptor {}
unsafe impl Sync for SendStreamDescriptor {}
impl Clone for SendStreamDescriptor {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

struct MfState {
    ring: Arc<SharedRingReader>,
    stream_queue: SendQueue,
    stop: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl MfState {
    fn stop_worker(&self) {
        self.stop.store(true, Ordering::Release);
        let handle = self.worker.lock().ok().and_then(|mut slot| slot.take());
        if let Some(handle) = handle {
            let _ = handle.join();
        }
    }
}

fn zero_guid() -> GUID {
    GUID::from_u128(0)
}

unsafe fn make_nv12_media_type(layout: &RingLayout) -> Result<windows::Win32::Media::MediaFoundation::IMFMediaType> {
    let media_type = unsafe { MFCreateMediaType()? };
    unsafe {
        media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        media_type.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)?;
        media_type.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        media_type.SetUINT64(
            &MF_MT_FRAME_SIZE,
            (u64::from(layout.width) << 32) | u64::from(layout.height),
        )?;
        media_type.SetUINT64(
            &MF_MT_FRAME_RATE,
            (u64::from(layout.fps) << 32) | 1,
        )?;
        media_type.SetUINT32(&MF_MT_ALL_SAMPLES_INDEPENDENT, 1)?;
    }
    Ok(media_type)
}

unsafe fn make_sample(frame: &[u8], layout: &RingLayout, time_hns: i64) -> Result<IMFSample> {
    let sample = unsafe { MFCreateSample()? };
    let buffer = unsafe { MFCreateMemoryBuffer(frame.len() as u32)? };
    let mut pointer = std::ptr::null_mut::<u8>();
    unsafe {
        buffer.Lock(&mut pointer, None, None)?;
        std::ptr::copy_nonoverlapping(frame.as_ptr(), pointer, frame.len());
        buffer.Unlock()?;
        buffer.SetCurrentLength(frame.len() as u32)?;
        sample.AddBuffer(&buffer)?;
        sample.SetSampleTime(time_hns)?;
        sample.SetSampleDuration(10_000_000 / i64::from(layout.fps.max(1)))?;
    }
    Ok(sample)
}

fn spawn_frame_worker(state: &Arc<MfState>) {
    let ring = Arc::clone(&state.ring);
    let queue = state.stream_queue.clone();
    let stop = Arc::clone(&state.stop);
    let handle = thread::spawn(move || {
        let layout = ring.layout().clone();
        let interval = Duration::from_millis(1_000 / u64::from(layout.fps.max(1)));
        let mut frame = Vec::new();
        let mut last_seq = 0u64;
        let mut time_hns = 0i64;
        while !stop.load(Ordering::Acquire) {
            if let Some(seq) = ring.read_latest(&mut frame) {
                if seq != last_seq {
                    last_seq = seq;
                    if let Ok(sample) = unsafe { make_sample(&frame, &layout, time_hns) } {
                        if let Ok(unknown) = sample.cast::<windows::core::IUnknown>() {
                            unsafe {
                                queue.queue_sample(&unknown);
                            }
                        }
                    }
                    time_hns = time_hns.saturating_add(10_000_000 / i64::from(layout.fps.max(1)));
                }
            }
            thread::sleep(interval);
        }
    });
    if let Ok(mut slot) = state.worker.lock() {
        *slot = Some(handle);
    }
}

#[implement(IMFMediaStream)]
struct MfMediaStream {
    queue: SendQueue,
    descriptor: SendStreamDescriptor,
}

impl IMFMediaEventGenerator_Impl for MfMediaStream_Impl {
    fn GetEvent(&self, dwflags: MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS) -> Result<IMFMediaEvent> {
        unsafe { self.queue.0.GetEvent(dwflags.0) }
    }

    fn BeginGetEvent(&self, pcallback: Ref<'_, IMFAsyncCallback>, punkstate: Ref<'_, windows::core::IUnknown>) -> Result<()> {
        let callback = pcallback.cloned().ok_or_else(Error::empty)?;
        let state = punkstate.cloned();
        unsafe { self.queue.0.BeginGetEvent(&callback, state.as_ref()) }
    }

    fn EndGetEvent(&self, presult: Ref<'_, IMFAsyncResult>) -> Result<IMFMediaEvent> {
        let result = presult.cloned().ok_or_else(Error::empty)?;
        unsafe { self.queue.0.EndGetEvent(&result) }
    }

    fn QueueEvent(
        &self,
        met: u32,
        guidextendedtype: *const GUID,
        hrstatus: windows::core::HRESULT,
        pvvalue: *const PROPVARIANT,
    ) -> Result<()> {
        unsafe {
            self.queue
                .0
                .QueueEventParamVar(met, guidextendedtype, hrstatus, pvvalue)
        }
    }
}

impl IMFMediaStream_Impl for MfMediaStream_Impl {
    fn GetMediaSource(&self) -> Result<IMFMediaSource> {
        Err(E_NOTIMPL.into())
    }

    fn GetStreamDescriptor(&self) -> Result<IMFStreamDescriptor> {
        Ok(self.descriptor.0.clone())
    }

    fn RequestSample(&self, _ptoken: Ref<'_, windows::core::IUnknown>) -> Result<()> {
        // The frame worker delivers samples as they arrive in the shared ring.
        Ok(())
    }
}

#[implement(IMFMediaSource)]
struct MfMediaSource {
    queue: SendQueue,
    descriptor: SendStreamDescriptor,
    state: Arc<MfState>,
    stream: SendStream,
}

impl MfMediaSource {
    fn create() -> Result<Self> {
        let ring = SharedRingReader::open().map_err(|message| Error::new(windows::Win32::Foundation::E_FAIL, message))?;
        let layout = ring.layout().clone();
        let ring = Arc::new(ring);
        let source_queue = SendQueue(unsafe { MFCreateEventQueue()? });
        let stream_queue = SendQueue(unsafe { MFCreateEventQueue()? });
        let media_type = unsafe { make_nv12_media_type(&layout)? };
        let stream_descriptor = SendStreamDescriptor(unsafe {
            MFCreateStreamDescriptor(0, &[Some(media_type)])
        }?);
        let state = Arc::new(MfState {
            ring,
            stream_queue: stream_queue.clone(),
            stop: Arc::new(AtomicBool::new(false)),
            worker: Mutex::new(None),
        });
        let stream_impl = MfMediaStream {
            queue: stream_queue,
            descriptor: stream_descriptor.clone(),
        };
        let stream: IMFMediaStream = stream_impl.into();
        let stream = SendStream(stream);
        Ok(Self {
            queue: source_queue,
            descriptor: stream_descriptor,
            state,
            stream,
        })
    }
}

impl Drop for MfMediaSource {
    fn drop(&mut self) {
        self.state.stop_worker();
    }
}

impl IMFMediaEventGenerator_Impl for MfMediaSource_Impl {
    fn GetEvent(&self, dwflags: MEDIA_EVENT_GENERATOR_GET_EVENT_FLAGS) -> Result<IMFMediaEvent> {
        unsafe { self.queue.0.GetEvent(dwflags.0) }
    }

    fn BeginGetEvent(&self, pcallback: Ref<'_, IMFAsyncCallback>, punkstate: Ref<'_, windows::core::IUnknown>) -> Result<()> {
        let callback = pcallback.cloned().ok_or_else(Error::empty)?;
        let state = punkstate.cloned();
        unsafe { self.queue.0.BeginGetEvent(&callback, state.as_ref()) }
    }

    fn EndGetEvent(&self, presult: Ref<'_, IMFAsyncResult>) -> Result<IMFMediaEvent> {
        let result = presult.cloned().ok_or_else(Error::empty)?;
        unsafe { self.queue.0.EndGetEvent(&result) }
    }

    fn QueueEvent(
        &self,
        met: u32,
        guidextendedtype: *const GUID,
        hrstatus: windows::core::HRESULT,
        pvvalue: *const PROPVARIANT,
    ) -> Result<()> {
        unsafe {
            self.queue
                .0
                .QueueEventParamVar(met, guidextendedtype, hrstatus, pvvalue)
        }
    }
}

impl IMFMediaSource_Impl for MfMediaSource_Impl {
    fn GetCharacteristics(&self) -> Result<u32> {
        // MFMEDIASOURCE_IS_LIVE
        Ok(0x0000_0001)
    }

    fn CreatePresentationDescriptor(&self) -> Result<IMFPresentationDescriptor> {
        unsafe { MFCreatePresentationDescriptor(Some(&[Some(self.descriptor.0.clone())])) }
    }

    fn Start(
        &self,
        _ppresentationdescriptor: Ref<'_, IMFPresentationDescriptor>,
        _pguidtimeformat: *const GUID,
        _pvarstartposition: *const PROPVARIANT,
    ) -> Result<()> {
        self.state.stop.store(false, Ordering::Release);
        if let Ok(stream) = self.stream.0.cast::<windows::core::IUnknown>() {
            unsafe {
                self.queue.queue_unknown(MENewStream.0 as u32, &stream);
                self.state
                    .stream_queue
                    .queue_unknown(MEStreamStarted.0 as u32, &stream);
            }
        }
        spawn_frame_worker(&self.state);
        Ok(())
    }

    fn Stop(&self) -> Result<()> {
        self.state.stop_worker();
        if let Ok(stream) = self.stream.0.cast::<windows::core::IUnknown>() {
            unsafe {
                self.state
                    .stream_queue
                    .queue_unknown(MEStreamStopped.0 as u32, &stream);
            }
        }
        Ok(())
    }

    fn Pause(&self) -> Result<()> {
        let _ = PCWSTR::null();
        Err(E_NOTIMPL.into())
    }

    fn Shutdown(&self) -> Result<()> {
        self.state.stop_worker();
        unsafe {
            let _ = self.queue.0.Shutdown();
            let _ = self.state.stream_queue.0.Shutdown();
        }
        Ok(())
    }
}

/// Creates the Media Foundation virtual camera media source object for COM activation.
pub fn create_media_source() -> Result<IMFMediaSource> {
    let source = MfMediaSource::create()?;
    let source: IMFMediaSource = source.into();
    Ok(source)
}
