//! Fits the phone's NV12 picture into the format a receiving program chose.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelLayout {
    Nv12,
    I420,
    Yuy2,
}

impl PixelLayout {
    pub fn bits_per_pixel(self) -> u16 {
        match self {
            PixelLayout::Nv12 | PixelLayout::I420 => 12,
            PixelLayout::Yuy2 => 16,
        }
    }

    pub fn frame_len(self, width: u32, height: u32) -> usize {
        width as usize * height as usize * usize::from(self.bits_per_pixel()) / 8
    }
}

const BLACK_Y: u8 = 16;
const NEUTRAL_UV: u8 = 128;

/// A black NV12 picture, shown while the phone's camera is off.
pub fn black_nv12(width: u32, height: u32, out: &mut Vec<u8>) {
    let luma = width as usize * height as usize;
    out.clear();
    out.resize(luma, BLACK_Y);
    out.resize(luma + luma / 2, NEUTRAL_UV);
}

/// The largest even-sized rectangle with the source's shape inside the target: (x, y, width, height).
pub fn fit(source: (u32, u32), target: (u32, u32)) -> (u32, u32, u32, u32) {
    let (sw, sh) = (u64::from(source.0.max(1)), u64::from(source.1.max(1)));
    let (tw, th) = (u64::from(target.0), u64::from(target.1));
    let (w, h) = if tw * sh <= th * sw { (tw, tw * sh / sw) } else { (th * sw / sh, th) };
    let w = ((w as u32) & !1).clamp(2, target.0);
    let h = ((h as u32) & !1).clamp(2, target.1);
    (((target.0 - w) / 2) & !1, ((target.1 - h) / 2) & !1, w, h)
}

/// For each output position: the first source position and the weight (0..256) of the next one.
fn steps(from: usize, to: usize) -> Vec<(usize, usize, u32)> {
    (0..to)
        .map(|index| {
            let center = ((2 * index as u64 + 1) * from as u64 * 128) / to as u64;
            let position = center.saturating_sub(128);
            let first = ((position >> 8) as usize).min(from - 1);
            (first, (first + 1).min(from - 1), (position & 255) as u32)
        })
        .collect()
}

struct Plane<'a> {
    data: &'a [u8],
    stride: usize,
    width: usize,
    height: usize,
}

/// Scales one plane with linear blending. `channels` is 1 for brightness and 2 for the colour pairs.
fn scale_plane(source: &Plane, out: &mut [u8], out_stride: usize, at: (usize, usize), size: (usize, usize), channels: usize) {
    let columns = steps(source.width, size.0);
    for (row, (y0, y1, fy)) in steps(source.height, size.1).into_iter().enumerate() {
        let top = &source.data[y0 * source.stride..][..source.stride];
        let bottom = &source.data[y1 * source.stride..][..source.stride];
        let start = (at.1 + row) * out_stride + at.0 * channels;
        let line = &mut out[start..start + size.0 * channels];
        for (pixel, &(x0, x1, fx)) in line.chunks_exact_mut(channels).zip(&columns) {
            for (channel, value) in pixel.iter_mut().enumerate() {
                let a = x0 * channels + channel;
                let b = x1 * channels + channel;
                let upper = u32::from(top[a]) * (256 - fx) + u32::from(top[b]) * fx;
                let lower = u32::from(bottom[a]) * (256 - fx) + u32::from(bottom[b]) * fx;
                *value = ((upper * (256 - fy) + lower * fy + 32_768) >> 16) as u8;
            }
        }
    }
}

/// Scales an NV12 picture to the target size, keeping its shape and filling the rest with black.
pub fn scale_nv12(source: &[u8], from: (u32, u32), to: (u32, u32), out: &mut Vec<u8>) {
    let (sw, sh) = (from.0 as usize, from.1 as usize);
    let (tw, th) = (to.0 as usize, to.1 as usize);
    if source.len() < sw * sh * 3 / 2 || sw < 2 || sh < 2 {
        black_nv12(to.0, to.1, out);
        return;
    }
    if from == to {
        out.clear();
        out.extend_from_slice(&source[..sw * sh * 3 / 2]);
        return;
    }
    black_nv12(to.0, to.1, out);
    let (x, y, w, h) = fit(from, to);
    let (x, y, w, h) = (x as usize, y as usize, w as usize, h as usize);
    let (source_y, source_uv) = source.split_at(sw * sh);
    let (out_y, out_uv) = out.split_at_mut(tw * th);
    let luma = Plane { data: source_y, stride: sw, width: sw, height: sh };
    let chroma = Plane { data: source_uv, stride: sw, width: sw / 2, height: sh / 2 };
    scale_plane(&luma, out_y, tw, (x, y), (w, h), 1);
    scale_plane(&chroma, out_uv, tw, (x / 2, y / 2), (w / 2, h / 2), 2);
}

/// Writes an NV12 picture in another layout of the same size. `out` must hold the whole picture.
pub fn write_layout(nv12: &[u8], width: u32, height: u32, layout: PixelLayout, out: &mut [u8]) {
    let (w, h) = (width as usize, height as usize);
    let (luma, chroma) = nv12.split_at(w * h);
    match layout {
        PixelLayout::Nv12 => out[..nv12.len()].copy_from_slice(nv12),
        PixelLayout::I420 => {
            let (out_y, rest) = out.split_at_mut(w * h);
            let (out_u, out_v) = rest.split_at_mut(w * h / 4);
            out_y.copy_from_slice(luma);
            for ((pair, u), v) in chroma.chunks_exact(2).zip(out_u).zip(out_v) {
                *u = pair[0];
                *v = pair[1];
            }
        }
        PixelLayout::Yuy2 => {
            for (row, line) in out.chunks_exact_mut(w * 2).take(h).enumerate() {
                let y = &luma[row * w..][..w];
                let uv = &chroma[(row / 2) * w..][..w];
                for ((pixels, y), uv) in line.chunks_exact_mut(4).zip(y.chunks_exact(2)).zip(uv.chunks_exact(2)) {
                    pixels.copy_from_slice(&[y[0], uv[0], y[1], uv[1]]);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fits_an_upright_picture_into_a_wide_one() {
        assert_eq!(fit((1080, 1920), (1280, 720)), (438, 0, 404, 720));
        assert_eq!(fit((1920, 1080), (1280, 720)), (0, 0, 1280, 720));
        assert_eq!(fit((1280, 720), (720, 1280)), (0, 438, 720, 404));
    }

    #[test]
    fn scaling_keeps_a_plain_colour_and_adds_black_bars() {
        let mut source = vec![200u8; 8 * 16];
        for _ in 0..(8 * 16 / 4) {
            source.extend_from_slice(&[60, 190]);
        }
        let mut out = Vec::new();
        scale_nv12(&source, (8, 16), (32, 16), &mut out);
        assert_eq!(out.len(), 32 * 16 * 3 / 2);
        assert_eq!(out[0], BLACK_Y);
        assert_eq!(out[16], 200);
        assert_eq!(&out[32 * 16 + 16..32 * 16 + 18], &[60, 190]);
        assert_eq!(&out[32 * 16..32 * 16 + 2], &[NEUTRAL_UV, NEUTRAL_UV]);
        for size in [(2, 2), (4096, 2), (2, 4096), (640, 360)] {
            scale_nv12(&source, (8, 16), size, &mut out);
            assert_eq!(out.len(), PixelLayout::Nv12.frame_len(size.0, size.1));
        }
    }

    #[test]
    fn a_short_picture_becomes_black_instead_of_failing() {
        let mut out = Vec::new();
        scale_nv12(&[1, 2, 3], (8, 8), (4, 2), &mut out);
        assert_eq!(out, [16, 16, 16, 16, 16, 16, 16, 16, 128, 128, 128, 128]);
    }

    #[test]
    fn writes_every_layout() {
        let nv12 = [1, 2, 3, 4, 5, 6, 7, 8, 10, 20, 11, 21];
        let mut same = [0u8; 12];
        write_layout(&nv12, 4, 2, PixelLayout::Nv12, &mut same);
        assert_eq!(same, nv12);
        let mut planar = [0u8; 12];
        write_layout(&nv12, 4, 2, PixelLayout::I420, &mut planar);
        assert_eq!(planar, [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 20, 21]);
        let mut packed = [0u8; 16];
        write_layout(&nv12, 4, 2, PixelLayout::Yuy2, &mut packed);
        assert_eq!(packed, [1, 10, 2, 20, 3, 11, 4, 21, 5, 10, 6, 20, 7, 11, 8, 21]);
    }
}
