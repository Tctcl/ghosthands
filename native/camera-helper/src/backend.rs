//! The running camera: decodes the phone's video and shares the pictures with other programs.

use crate::decoder::Decoder;
use crate::protocol::{FrameRule, PixelFormat};
use crate::ring::RingLayout;
use crate::ring_win::SharedRingWriter;

pub struct ActiveCamera {
    /// Always present, except for the moment a new size replaces the old one.
    ring: Option<SharedRingWriter>,
    layout: RingLayout,
    decoder: Option<Decoder>,
}

impl ActiveCamera {
    pub fn start(width: u32, height: u32, fps: u32, format: PixelFormat) -> Result<Self, String> {
        let layout = RingLayout::new(width, height, fps)?;
        let decoder = match format {
            PixelFormat::Nv12 => None,
            PixelFormat::H264 => Some(Decoder::new(width, height, fps)?),
        };
        Ok(Self { ring: Some(SharedRingWriter::create(layout)?), layout, decoder })
    }

    pub fn frame_rule(&self) -> FrameRule {
        if self.decoder.is_some() { FrameRule::Any } else { FrameRule::Exact(self.layout.frame_len) }
    }

    /// Shares one picture. An error the camera can recover from is only logged.
    pub fn push_frame(&mut self, frame: &[u8]) -> Result<(), String> {
        let Some(decoder) = self.decoder.as_mut() else { return self.share(frame) };
        match decoder.decode(frame) {
            Ok(Some(picture)) => {
                self.resize(picture.width, picture.height)?;
                self.share(&picture.nv12)
            }
            Ok(None) => Ok(()),
            Err(message) => {
                eprintln!("{message}");
                Ok(())
            }
        }
    }

    fn resize(&mut self, width: u32, height: u32) -> Result<(), String> {
        if (width, height) == (self.layout.width, self.layout.height) && self.ring.is_some() {
            return Ok(());
        }
        self.layout = RingLayout::new(width, height, self.layout.fps)?;
        // The old ring marks the shared memory as unused when it goes, so it must go first.
        self.ring = None;
        self.ring = Some(SharedRingWriter::create(self.layout)?);
        Ok(())
    }

    fn share(&mut self, nv12: &[u8]) -> Result<(), String> {
        if let Some(ring) = self.ring.as_mut() {
            ring.write_frame(nv12)?;
        }
        Ok(())
    }
}
