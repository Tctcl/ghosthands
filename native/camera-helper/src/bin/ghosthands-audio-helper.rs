//! Windows audio helper for Ghosthands phone audio.
//!
//! `ghosthands-audio-helper play --device-id <endpoint>` reads raw PCM from
//! stdin (48 kHz stereo signed 16-bit little endian) and plays it to a chosen
//! WASAPI render endpoint, such as VB-Cable's CABLE Input.
//!
//! `ghosthands-audio-helper capture-loopback` captures the Windows default
//! output through WASAPI loopback and writes raw PCM in the same format to
//! stdout, ready to stream to the phone.

use std::io::{self, Read, Write};
use std::ptr;
use std::thread;
use std::time::Duration;

use windows::core::PCWSTR;
use windows::Win32::Media::Audio::{
    eConsole, eRender, IAudioCaptureClient, IAudioClient, IAudioRenderClient, IMMDevice,
    IMMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
    AUDCLNT_STREAMFLAGS_LOOPBACK, MMDeviceEnumerator, WAVEFORMATEX,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED,
};

const SAMPLE_RATE: u32 = 48_000;
const BYTES_PER_FRAME: usize = 4;

const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
const SUBTYPE_FLOAT_FIRST_WORD: u32 = 3;

#[derive(Clone, Copy, Debug)]
struct MixFormat {
    sample_rate: u32,
    channels: u16,
    bits: u16,
    is_float: bool,
    block_align: u16,
}

impl MixFormat {
    fn bytes_per_sample(&self) -> usize {
        (self.bits as usize) / 8
    }
}

fn read_u16(bytes: *const u8, offset: usize) -> u16 {
    unsafe { ptr::read_unaligned(bytes.add(offset).cast::<u16>()) }
}

fn read_u32(bytes: *const u8, offset: usize) -> u32 {
    unsafe { ptr::read_unaligned(bytes.add(offset).cast::<u32>()) }
}

fn parse_format(bytes: *const u8) -> MixFormat {
    let tag = read_u16(bytes, 0);
    let channels = read_u16(bytes, 2);
    let sample_rate = read_u32(bytes, 4);
    let block_align = read_u16(bytes, 12);
    let bits = read_u16(bytes, 14);
    let mut is_float = tag == WAVE_FORMAT_IEEE_FLOAT;
    if tag == WAVE_FORMAT_EXTENSIBLE {
        let sub_format_first = read_u32(bytes, 24);
        is_float = sub_format_first == SUBTYPE_FLOAT_FIRST_WORD;
    }
    MixFormat {
        sample_rate,
        channels,
        bits,
        is_float,
        block_align: if block_align == 0 {
            channels * bits / 8
        } else {
            block_align
        },
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn init_com() -> Result<(), String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    Ok(())
}

fn enumerator() -> Result<IMMDeviceEnumerator, String> {
    unsafe {
        CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|error| format!("Could not open the Windows audio devices: {error}"))
    }
}

fn activate_client(device: &IMMDevice) -> Result<IAudioClient, String> {
    unsafe {
        device
            .Activate::<IAudioClient>(CLSCTX_ALL, None)
            .map_err(|error| format!("Could not activate the Windows audio client: {error}"))
    }
}

/// Reads the device mix format, initializes shared mode and frees the format pointer.
fn initialize_shared(
    client: &IAudioClient,
    flags: u32,
    buffer_hns: i64,
) -> Result<MixFormat, String> {
    let raw = unsafe {
        client
            .GetMixFormat()
            .map_err(|error| format!("Could not read the Windows mix format: {error}"))?
    };
    if raw.is_null() {
        return Err("Windows returned no audio mix format.".to_string());
    }
    let format = parse_format(raw.cast::<u8>());
    let result = unsafe {
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            flags,
            buffer_hns,
            0,
            raw,
            None,
        )
    };
    unsafe {
        CoTaskMemFree(Some(raw.cast::<WAVEFORMATEX>() as *const _));
    }
    result.map_err(|error| format!("Could not initialize Windows audio: {error}"))?;
    if format.channels == 0 || format.sample_rate == 0 || format.bits == 0 {
        return Err("Windows returned an unsupported audio format.".to_string());
    }
    Ok(format)
}

fn decode_sample(ptr: *const u8, format: MixFormat) -> f32 {
    if format.is_float && format.bits == 32 {
        let value = unsafe { ptr::read_unaligned(ptr.cast::<f32>()) };
        return value;
    }
    match format.bits {
        16 => {
            let value = unsafe { ptr::read_unaligned(ptr.cast::<i16>()) };
            value as f32 / 32_768.0
        }
        24 => {
            let bytes = unsafe { std::slice::from_raw_parts(ptr, 3) };
            let raw = i32::from_le_bytes([bytes[0], bytes[1], bytes[2], 0]);
            let signed = if raw & 0x0080_0000 != 0 { raw | !0x00ff_ffff } else { raw };
            signed as f32 / 8_388_608.0
        }
        32 => {
            let value = unsafe { ptr::read_unaligned(ptr.cast::<i32>()) };
            value as f32 / 2_147_483_648.0
        }
        _ => 0.0,
    }
}

fn decode_stereo(data: *const u8, frames: u32, format: MixFormat) -> Vec<[f32; 2]> {
    let bytes_per_sample = format.bytes_per_sample();
    let frame_bytes = format.block_align as usize;
    let mut out = Vec::with_capacity(frames as usize);
    if data.is_null() || bytes_per_sample == 0 {
        return vec![[0.0, 0.0]; frames as usize];
    }
    for frame in 0..frames as usize {
        let base = unsafe { data.add(frame * frame_bytes) };
        let left = decode_sample(base, format);
        let right = if format.channels >= 2 {
            decode_sample(unsafe { base.add(bytes_per_sample) }, format)
        } else {
            left
        };
        out.push([left, right]);
    }
    out
}

struct StereoResampler {
    step: f64,
    next_pos: f64,
    prev: Option<[f32; 2]>,
    total_in: u64,
}

impl StereoResampler {
    fn new(input_rate: u32, output_rate: u32) -> Self {
        Self {
            step: input_rate as f64 / output_rate.max(1) as f64,
            next_pos: 0.0,
            prev: None,
            total_in: 0,
        }
    }

    fn process(&mut self, frames: &[[f32; 2]]) -> Vec<[f32; 2]> {
        if frames.is_empty() {
            return Vec::new();
        }
        let mut source: Vec<[f32; 2]> = Vec::with_capacity(frames.len() + 1);
        let source_start: i64;
        if let Some(previous) = self.prev {
            source.push(previous);
            source_start = self.total_in as i64 - 1;
        } else {
            source_start = self.total_in as i64;
        }
        source.extend_from_slice(frames);
        let last_index = (self.total_in + frames.len() as u64 - 1) as f64;
        let mut out = Vec::new();
        while self.next_pos <= last_index {
            let floor = self.next_pos.floor();
            let fraction = self.next_pos - floor;
            let local = floor as i64 - source_start;
            if local < 0 {
                self.next_pos += self.step;
                continue;
            }
            let index = local as usize;
            let Some(first) = source.get(index).copied() else {
                break;
            };
            let value = if fraction == 0.0 {
                first
            } else {
                let Some(second) = source.get(index + 1).copied() else {
                    break;
                };
                let mix = |a: f32, b: f32| a + (b - a) * fraction as f32;
                [mix(first[0], second[0]), mix(first[1], second[1])]
            };
            out.push(value);
            self.next_pos += self.step;
        }
        self.prev = frames.last().copied();
        self.total_in += frames.len() as u64;
        out
    }
}

fn encode_sample(value: f32, format: MixFormat, out: &mut Vec<u8>) {
    let clamped = value.clamp(-1.0, 1.0);
    if format.is_float && format.bits == 32 {
        out.extend_from_slice(&clamped.to_le_bytes());
        return;
    }
    match format.bits {
        16 => {
            let sample = (clamped * 32_767.0).round() as i16;
            out.extend_from_slice(&sample.to_le_bytes());
        }
        24 => {
            let sample = (clamped * 8_388_607.0).round() as i32;
            let bytes = sample.to_le_bytes();
            out.extend_from_slice(&bytes[0..3]);
        }
        32 => {
            let sample = (clamped * 2_147_483_647.0).round() as i32;
            out.extend_from_slice(&sample.to_le_bytes());
        }
        _ => {
            out.extend_from_slice(&0i16.to_le_bytes());
        }
    }
}

fn encode_for_mix(frames: &[[f32; 2]], format: MixFormat) -> Vec<u8> {
    let mut out = Vec::with_capacity(frames.len() * format.block_align as usize);
    for frame in frames {
        let channels = format.channels.max(1) as usize;
        for channel in 0..channels {
            let value = if channels == 1 {
                (frame[0] + frame[1]) / 2.0
            } else if channel == 0 {
                frame[0]
            } else if channel == 1 {
                frame[1]
            } else {
                0.0
            };
            encode_sample(value, format, &mut out);
        }
    }
    out
}

fn encode_s16_stereo(frames: &[[f32; 2]]) -> Vec<u8> {
    let mut out = Vec::with_capacity(frames.len() * BYTES_PER_FRAME);
    for frame in frames {
        let left = (frame[0].clamp(-1.0, 1.0) * 32_768.0)
            .round()
            .clamp(-32_768.0, 32_767.0) as i16;
        let right = (frame[1].clamp(-1.0, 1.0) * 32_768.0)
            .round()
            .clamp(-32_768.0, 32_767.0) as i16;
        out.extend_from_slice(&left.to_le_bytes());
        out.extend_from_slice(&right.to_le_bytes());
    }
    out
}

fn decode_s16_to_stereo(bytes: &[u8], channels: u16) -> Vec<[f32; 2]> {
    let channels = channels.max(1) as usize;
    let frame_bytes = channels * 2;
    let mut out = Vec::with_capacity(bytes.len() / frame_bytes.max(1));
    let mut offset = 0;
    while offset + frame_bytes <= bytes.len() {
        let left = i16::from_le_bytes([bytes[offset], bytes[offset + 1]]) as f32 / 32_768.0;
        let right = if channels >= 2 {
            i16::from_le_bytes([bytes[offset + 2], bytes[offset + 3]]) as f32 / 32_768.0
        } else {
            left
        };
        out.push([left, right]);
        offset += frame_bytes;
    }
    out
}

fn run_play(device_id: &str, input_rate: u32, input_channels: u16) -> Result<(), String> {
    if device_id.trim().is_empty() {
        return Err("No playback device id was passed to the audio helper.".to_string());
    }
    init_com()?;
    let enumerator = enumerator()?;
    let device: IMMDevice = eps_get_device(&enumerator, device_id)?;
    let client = activate_client(&device)?;
    let format = initialize_shared(&client, 0, 40_000_000)?;
    let buffer_frames = unsafe {
        client
            .GetBufferSize()
            .map_err(|error| format!("Could not read the audio buffer size: {error}"))?
    };
    let render: IAudioRenderClient = unsafe {
        client
            .GetService()
            .map_err(|error| format!("Could not open the audio render client: {error}"))?
    };
    unsafe {
        client.Start().map_err(|error| format!("Could not start playback: {error}"))?;
    }
    eprintln!(
        "ghosthands-audio-helper playing to {device_id} ({sample_rate} Hz, {channels} ch, {bits} bit{})",
        if format.is_float { " float" } else { "" },
        sample_rate = format.sample_rate,
        channels = format.channels,
        bits = format.bits
    );

    let stdin = io::stdin();
    let mut input = stdin.lock();
    let mut resampler = StereoResampler::new(input_rate, format.sample_rate);
    let input_frame_bytes = (input_channels.max(1) as usize) * 2;
    let mut raw = vec![0u8; input_frame_bytes * 1024];
    loop {
        let read = match input.read(&mut raw) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(format!("Could not read audio input: {error}")),
        };
        let usable = read - (read % input_frame_bytes);
        if usable == 0 {
            continue;
        }
        let frames = resampler.process(&decode_s16_to_stereo(&raw[..usable], input_channels));
        if frames.is_empty() {
            continue;
        }
        let encoded = encode_for_mix(&frames, format);
        let frame_bytes = format.block_align.max(1) as usize;
        let total_frames = encoded.len() / frame_bytes;
        let mut written_frames = 0usize;
        while written_frames < total_frames {
            let padding = unsafe {
                client
                    .GetCurrentPadding()
                    .map_err(|error| format!("Could not read the audio padding: {error}"))?
            };
            let available = buffer_frames.saturating_sub(padding) as usize;
            if available == 0 {
                thread::sleep(Duration::from_millis(4));
                continue;
            }
            let count = available.min(total_frames - written_frames) as u32;
            let data = unsafe {
                render
                    .GetBuffer(count)
                    .map_err(|error| format!("Could not get the audio buffer: {error}"))?
            };
            let source = &encoded[written_frames * frame_bytes..(written_frames + count as usize) * frame_bytes];
            unsafe {
                ptr::copy_nonoverlapping(source.as_ptr(), data, source.len());
            }
            unsafe {
                render
                    .ReleaseBuffer(count, 0)
                    .map_err(|error| format!("Could not release the audio buffer: {error}"))?;
            }
            written_frames += count as usize;
        }
    }
    unsafe {
        let _ = client.Stop();
    }
    Ok(())
}

fn eps_get_device(enumerator: &IMMDeviceEnumerator, device_id: &str) -> Result<IMMDevice, String> {
    let wide_id = wide(device_id);
    unsafe {
        enumerator
            .GetDevice(PCWSTR(wide_id.as_ptr()))
            .map_err(|error| format!("Could not find audio endpoint {device_id}: {error}"))
    }
}

fn run_capture_loopback() -> Result<(), String> {
    init_com()?;
    let enumerator = enumerator()?;
    let device = unsafe {
        enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|error| format!("Could not find the default playback device: {error}"))?
    };
    let client = activate_client(&device)?;
    let format = initialize_shared(&client, AUDCLNT_STREAMFLAGS_LOOPBACK, 20_000_000)?;
    let capture: IAudioCaptureClient = unsafe {
        client
            .GetService()
            .map_err(|error| format!("Could not open the loopback capture client: {error}"))?
    };
    unsafe {
        client
            .Start()
            .map_err(|error| format!("Could not start loopback capture: {error}"))?;
    }
    let mut resampler = StereoResampler::new(format.sample_rate, SAMPLE_RATE);
    let stdout = io::stdout();
    let mut output = stdout.lock();
    loop {
        let packet = unsafe {
            capture
                .GetNextPacketSize()
                .map_err(|error| format!("Could not read the loopback packet size: {error}"))?
        };
        if packet == 0 {
            thread::sleep(Duration::from_millis(5));
            continue;
        }
        let mut data: *mut u8 = ptr::null_mut();
        let mut frames = 0u32;
        let mut flags = 0u32;
        unsafe {
            capture
                .GetBuffer(&mut data, &mut frames, &mut flags, None, None)
                .map_err(|error| format!("Could not read the loopback buffer: {error}"))?;
        }
        let source = if (flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 {
            vec![[0.0f32, 0.0f32]; frames as usize]
        } else {
            decode_stereo(data, frames, format)
        };
        unsafe {
            capture
                .ReleaseBuffer(frames)
                .map_err(|error| format!("Could not release the loopback buffer: {error}"))?;
        }
        let resampled = resampler.process(&source);
        if !resampled.is_empty() {
            let bytes = encode_s16_stereo(&resampled);
            output
                .write_all(&bytes)
                .and_then(|_| output.flush())
                .map_err(|error| format!("Could not write captured audio: {error}"))?;
        }
    }
}

fn run() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("play") => {
            let mut device_id: Option<String> = None;
            let mut input_rate: u32 = SAMPLE_RATE;
            let mut input_channels: u16 = 2;
            let mut index = 1;
            while index < args.len() {
                match args[index].as_str() {
                    "--device-id" => {
                        index += 1;
                        let Some(value) = args.get(index) else {
                            return Err("play --device-id needs an endpoint id.".to_string());
                        };
                        device_id = Some(value.clone());
                    }
                    "--rate" => {
                        index += 1;
                        let Some(value) = args.get(index) else {
                            return Err("play --rate needs a sample rate.".to_string());
                        };
                        input_rate = value
                            .parse::<u32>()
                            .map_err(|_| format!("Invalid input sample rate \"{value}\"."))?;
                        if input_rate < 8_000 || input_rate > 192_000 {
                            return Err("The input sample rate must be between 8000 and 192000.".to_string());
                        }
                    }
                    "--channels" => {
                        index += 1;
                        let Some(value) = args.get(index) else {
                            return Err("play --channels needs 1 or 2.".to_string());
                        };
                        input_channels = value
                            .parse::<u16>()
                            .map_err(|_| format!("Invalid input channel count \"{value}\"."))?;
                        if input_channels != 1 && input_channels != 2 {
                            return Err("The input channel count must be 1 or 2.".to_string());
                        }
                    }
                    other => {
                        return Err(format!(
                            "Unknown argument \"{other}\". Use play --device-id <id> [--rate <hz>] [--channels 1|2] or capture-loopback."
                        ))
                    }
                }
                index += 1;
            }
            let Some(device_id) = device_id else {
                return Err("play needs --device-id <id>.".to_string());
            };
            run_play(&device_id, input_rate, input_channels)
        }
        Some("capture-loopback") => {
            if args.len() != 1 {
                return Err("capture-loopback takes no arguments.".to_string());
            }
            run_capture_loopback()
        }
        Some("--help") | Some("-h") | None => {
            eprintln!("ghosthands-audio-helper");
            eprintln!("  play --device-id <endpoint>   play raw PCM from stdin to a Windows render endpoint");
            eprintln!("  capture-loopback              write default output loopback PCM to stdout");
            Ok(())
        }
        Some(other) => Err(format!(
            "Unknown mode \"{other}\". Use play --device-id <id> or capture-loopback."
        )),
    }
}

fn main() {
    if let Err(message) = run() {
        eprintln!("ghosthands-audio-helper: {message}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resampler_keeps_48k_and_stereo_unchanged() {
        let mut resampler = StereoResampler::new(48_000, 48_000);
        let frames = vec![[0.25f32, -0.25f32], [0.5, -0.5], [0.75, -0.75]];
        let out = resampler.process(&frames);
        assert_eq!(out, frames);
        let next = resampler.process(&[[1.0, -1.0]]);
        assert_eq!(next, vec![[1.0, -1.0]]);
    }

    #[test]
    fn resampler_halves_frames_and_keeps_phase() {
        let mut resampler = StereoResampler::new(96_000, 48_000);
        let frames = vec![[0.0, 0.0], [1.0, 1.0], [2.0, 2.0], [3.0, 3.0]];
        let out = resampler.process(&frames);
        assert_eq!(out, vec![[0.0, 0.0], [2.0, 2.0]]);
    }

    #[test]
    fn s16_stereo_round_trips_through_float() {
        let raw = vec![0u8, 0, 255, 127, 0, 128, 255, 255];
        let decoded = decode_s16_to_stereo(&raw, 2);
        let encoded = encode_s16_stereo(&decoded);
        assert_eq!(encoded, raw);
    }

    #[test]
    fn mono_s16_input_duplicates_to_stereo() {
        let raw = vec![0u8, 0, 0, 64];
        let decoded = decode_s16_to_stereo(&raw, 1);
        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0], decoded[0]);
        assert_eq!(decoded[1][0], decoded[1][1]);
    }

    #[test]
    fn encodes_float_and_pcm_mix_formats() {
        let float_format = MixFormat {
            sample_rate: 48_000,
            channels: 2,
            bits: 32,
            is_float: true,
            block_align: 8,
        };
        let bytes = encode_for_mix(&[[0.5, -0.5]], float_format);
        assert_eq!(bytes.len(), 8);
        let as_f32 = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        assert!((as_f32 - 0.5).abs() < 0.001);
        let pcm_format = MixFormat {
            sample_rate: 48_000,
            channels: 1,
            bits: 16,
            is_float: false,
            block_align: 2,
        };
        let mono = encode_for_mix(&[[1.0, 0.0]], pcm_format);
        assert_eq!(mono, 16_384i16.to_le_bytes());
    }
}
