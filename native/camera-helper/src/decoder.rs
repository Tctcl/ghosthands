//! Turns the phone's H.264 video into NV12 pictures with the decoder built into Windows.

use std::mem::ManuallyDrop;

use windows::core::{Result, HRESULT};
use windows::Win32::Foundation::E_UNEXPECTED;
use windows::Win32::Media::MediaFoundation::{
    IMFMediaType, IMFSample, IMFTransform, MFCreateMediaType, MFCreateMemoryBuffer, MFCreateSample, MFMediaType_Video,
    MFShutdown, MFStartup, MFVideoArea, MFVideoFormat_H264, MFVideoFormat_NV12, CLSID_MSH264DecoderMFT,
    CODECAPI_AVLowLatencyMode, MFSTARTUP_LITE, MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, MFT_OUTPUT_DATA_BUFFER,
    MF_E_TRANSFORM_NEED_MORE_INPUT, MF_E_TRANSFORM_STREAM_CHANGE, MF_MT_DEFAULT_STRIDE, MF_MT_FRAME_RATE,
    MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_MINIMUM_DISPLAY_APERTURE, MF_MT_SUBTYPE, MF_VERSION,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};

/// Where the picture sits inside the decoder's buffer, which is padded to whole blocks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Geometry {
    stride: usize,
    rows: usize,
    x: usize,
    y: usize,
    width: u32,
    height: u32,
}

/// Media Foundation and COM for this thread, released after everything that uses them.
struct Runtime;

impl Runtime {
    fn start() -> Result<Self> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            if let Err(error) = MFStartup(MF_VERSION, MFSTARTUP_LITE) {
                CoUninitialize();
                return Err(error);
            }
        }
        Ok(Self)
    }
}

impl Drop for Runtime {
    fn drop(&mut self) {
        unsafe {
            let _ = MFShutdown();
            CoUninitialize();
        }
    }
}

pub struct Decoder {
    transform: IMFTransform,
    geometry: Option<Geometry>,
    time: i64,
    frame_time: i64,
    // Last, so it is released after the decoder.
    _runtime: Runtime,
}

pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub nv12: Vec<u8>,
}

impl Decoder {
    pub fn new(width: u32, height: u32, fps: u32) -> std::result::Result<Self, String> {
        Self::open(width, height, fps).map_err(|error| {
            format!("Windows could not open its video decoder ({error}). On Windows N editions, install the Media Feature Pack, then try again.")
        })
    }

    fn open(width: u32, height: u32, fps: u32) -> Result<Self> {
        let runtime = Runtime::start()?;
        unsafe {
            let transform: IMFTransform = CoCreateInstance(&CLSID_MSH264DecoderMFT, None, CLSCTX_INPROC_SERVER)?;
            // One picture out for every picture in, instead of a delay of several pictures.
            if let Ok(attributes) = transform.GetAttributes() {
                let _ = attributes.SetUINT32(&CODECAPI_AVLowLatencyMode, 1);
            }
            let input = MFCreateMediaType()?;
            input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
            input.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?;
            input.SetUINT64(&MF_MT_FRAME_SIZE, u64::from(width) << 32 | u64::from(height))?;
            input.SetUINT64(&MF_MT_FRAME_RATE, u64::from(fps) << 32 | 1)?;
            transform.SetInputType(0, &input, 0)?;
            let mut decoder = Self {
                transform,
                geometry: None,
                time: 0,
                frame_time: 10_000_000 / i64::from(fps.max(1)),
                _runtime: runtime,
            };
            decoder.choose_output()?;
            decoder.transform.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?;
            Ok(decoder)
        }
    }

    fn choose_output(&mut self) -> Result<()> {
        for index in 0.. {
            let output = unsafe { self.transform.GetOutputAvailableType(0, index)? };
            if unsafe { output.GetGUID(&MF_MT_SUBTYPE)? } == MFVideoFormat_NV12 {
                unsafe { self.transform.SetOutputType(0, &output, 0)? };
                self.geometry = Some(geometry_of(&output)?);
                return Ok(());
            }
        }
        Err(E_UNEXPECTED.into())
    }

    /// Feeds one encoded picture (Annex B) and returns the newest decoded one, if any is ready.
    pub fn decode(&mut self, data: &[u8]) -> std::result::Result<Option<Picture>, String> {
        self.feed(data).map_err(|error| format!("Windows could not decode the phone's video: {error}"))
    }

    fn feed(&mut self, data: &[u8]) -> Result<Option<Picture>> {
        let sample = new_sample(data.len())?;
        unsafe {
            let buffer = sample.GetBufferByIndex(0)?;
            let mut target = std::ptr::null_mut();
            buffer.Lock(&mut target, None, None)?;
            std::ptr::copy_nonoverlapping(data.as_ptr(), target, data.len());
            buffer.Unlock()?;
            buffer.SetCurrentLength(data.len() as u32)?;
            sample.SetSampleTime(self.time)?;
            sample.SetSampleDuration(self.frame_time)?;
        }
        self.time += self.frame_time;
        unsafe { self.transform.ProcessInput(0, &sample, 0)? };
        let mut newest = None;
        while let Some(picture) = self.take()? {
            newest = Some(picture);
        }
        Ok(newest)
    }

    fn take(&mut self) -> Result<Option<Picture>> {
        // A new format is announced at most once per picture; the limit only guards against a loop.
        for _ in 0..4 {
            let info = unsafe { self.transform.GetOutputStreamInfo(0)? };
            let sample = new_sample(info.cbSize as usize)?;
            let mut outputs = [MFT_OUTPUT_DATA_BUFFER {
                pSample: ManuallyDrop::new(Some(sample.clone())),
                ..Default::default()
            }];
            let mut status = 0;
            let result = unsafe { self.transform.ProcessOutput(0, &mut outputs, &mut status) };
            let [output] = outputs;
            drop(ManuallyDrop::into_inner(output.pSample));
            drop(ManuallyDrop::into_inner(output.pEvents));
            match result.map_err(|error| error.code()) {
                Ok(()) => return self.copy_out(&sample).map(Some),
                Err(MF_E_TRANSFORM_NEED_MORE_INPUT) => return Ok(None),
                Err(MF_E_TRANSFORM_STREAM_CHANGE) => self.choose_output()?,
                Err(code) => return Err(code.into()),
            }
        }
        Err(E_UNEXPECTED.into())
    }

    fn copy_out(&self, sample: &IMFSample) -> Result<Picture> {
        let geometry = self.geometry.ok_or(E_UNEXPECTED)?;
        unsafe {
            let buffer = sample.ConvertToContiguousBuffer()?;
            let (mut data, mut length) = (std::ptr::null_mut(), 0);
            buffer.Lock(&mut data, None, Some(&mut length))?;
            let nv12 = crop_nv12(std::slice::from_raw_parts(data, length as usize), &geometry);
            buffer.Unlock()?;
            let nv12 = nv12.ok_or(E_UNEXPECTED)?;
            Ok(Picture { width: geometry.width, height: geometry.height, nv12 })
        }
    }
}

fn new_sample(size: usize) -> Result<IMFSample> {
    let size = u32::try_from(size).map_err(|_| windows::core::Error::from(HRESULT(E_UNEXPECTED.0)))?;
    unsafe {
        let sample = MFCreateSample()?;
        sample.AddBuffer(&MFCreateMemoryBuffer(size)?)?;
        Ok(sample)
    }
}

fn geometry_of(output: &IMFMediaType) -> Result<Geometry> {
    let size = unsafe { output.GetUINT64(&MF_MT_FRAME_SIZE)? };
    let (coded_width, coded_height) = ((size >> 32) as u32, size as u32);
    let stride = unsafe { output.GetUINT32(&MF_MT_DEFAULT_STRIDE) }.unwrap_or(coded_width);
    let mut area = MFVideoArea::default();
    let bytes = unsafe {
        std::slice::from_raw_parts_mut((&raw mut area).cast::<u8>(), std::mem::size_of::<MFVideoArea>())
    };
    let (mut x, mut y, mut width, mut height) = (0, 0, coded_width, coded_height);
    if unsafe { output.GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, bytes, None) }.is_ok()
        && area.Area.cx > 0
        && area.Area.cy > 0
    {
        x = area.OffsetX.value.max(0) as usize & !1;
        y = area.OffsetY.value.max(0) as usize & !1;
        width = area.Area.cx as u32;
        height = area.Area.cy as u32;
    }
    Ok(Geometry { stride: stride as usize, rows: coded_height as usize, x, y, width: width & !1, height: height & !1 })
}

fn crop_nv12(data: &[u8], geometry: &Geometry) -> Option<Vec<u8>> {
    let Geometry { stride, rows, x, y, .. } = *geometry;
    let (width, height) = (geometry.width as usize, geometry.height as usize);
    if x + width > stride || y + height > rows {
        return None;
    }
    let mut out = Vec::with_capacity(width * height * 3 / 2);
    let chroma = stride * rows;
    let luma_rows = (y..y + height).map(|row| row * stride + x);
    let chroma_rows = (y / 2..(y + height) / 2).map(|row| chroma + row * stride + x);
    for start in luma_rows.chain(chroma_rows) {
        out.extend_from_slice(data.get(start..start + width)?);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cuts_the_picture_out_of_the_padded_buffer() {
        let geometry = Geometry { stride: 4, rows: 4, x: 0, y: 0, width: 2, height: 2 };
        let data: Vec<u8> = (0..24).collect();
        assert_eq!(crop_nv12(&data, &geometry), Some(vec![0, 1, 4, 5, 16, 17]));
        assert_eq!(crop_nv12(&data[..17], &geometry), None);
        assert_eq!(crop_nv12(&data, &Geometry { width: 6, ..geometry }), None);
    }

    #[test]
    fn opens_the_windows_decoder_and_survives_bad_data() {
        let mut decoder = Decoder::new(1280, 720, 30).expect("open decoder");
        for _ in 0..5 {
            assert!(!matches!(decoder.decode(&[0, 0, 0, 1, 0x65, 1, 2, 3]), Ok(Some(_))));
        }
    }
}
