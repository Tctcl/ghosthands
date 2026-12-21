// Renders the brand app icon into PNG and ICO files for electron-builder.
// The shapes follow docs/brand/ghosthands-app-icon.svg (viewBox 0 0 64 64)
// and are drawn here with plain Node APIs so no image tool is needed.
// Run with Node's built-in TypeScript support: node scripts/make-icons.ts
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

type Rgb = readonly [number, number, number];

const BACKGROUND: Rgb = [15, 17, 21];
const MINT: Rgb = [124, 242, 196];
const SUPERSAMPLE = 4;

function inRect(x: number, y: number, left: number, top: number, width: number, height: number): boolean {
  return x >= left && x <= left + width && y >= top && y <= top + height;
}

function inRoundedRect(
  x: number,
  y: number,
  left: number,
  top: number,
  width: number,
  height: number,
  radius: number,
): boolean {
  if (!inRect(x, y, left, top, width, height)) return false;
  const cx = Math.min(Math.max(x, left + radius), left + width - radius);
  const cy = Math.min(Math.max(y, top + radius), top + height - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

function inDisk(x: number, y: number, cx: number, cy: number, radius: number): boolean {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/** The ghost body in the icon: a half-circle top, straight sides and three feet. */
function inGhost(x: number, y: number): boolean {
  if (y <= 38 && inDisk(x, y, 32, 38, 18)) return true;
  if (inRect(x, y, 14, 38, 36, 14)) return true;
  return inDisk(x, y, 20, 52, 6) || inDisk(x, y, 32, 52, 6) || inDisk(x, y, 44, 52, 6);
}

/** The colour at a point in the 64x64 viewBox, or null outside the rounded square. */
function sampleIcon(x: number, y: number): Rgb | null {
  if (!inRoundedRect(x, y, 0, 0, 64, 64, 14)) return null;
  // The mark is drawn inside <g transform="translate(6 7) scale(0.8)">.
  const gx = (x - 6) / 0.8;
  const gy = (y - 7) / 0.8;
  const mark =
    inRoundedRect(gx, gy, 20, 5, 10, 30, 5) ||
    inDisk(gx, gy, 37.5, 22.5, 5.5) ||
    inDisk(gx, gy, 46, 27.5, 5) ||
    inGhost(gx, gy);
  if (!mark) return BACKGROUND;
  if (inEllipse(gx, gy, 27, 40, 2.6, 3.6) || inEllipse(gx, gy, 37, 40, 2.6, 3.6)) return BACKGROUND;
  return MINT;
}

function render(size: number): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const total = SUPERSAMPLE * SUPERSAMPLE;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let covered = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = ((px + (sx + 0.5) / SUPERSAMPLE) / size) * 64;
          const y = ((py + (sy + 0.5) / SUPERSAMPLE) / size) * 64;
          const color = sampleIcon(x, y);
          if (color === null) continue;
          red += color[0];
          green += color[1];
          blue += color[2];
          covered++;
        }
      }
      const index = (py * size + px) * 4;
      if (covered > 0) {
        pixels[index] = Math.round(red / covered);
        pixels[index + 1] = Math.round(green / covered);
        pixels[index + 2] = Math.round(blue / covered);
        pixels[index + 3] = Math.round((255 * covered) / total);
      }
    }
  }
  return pixels;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const dataBuffer = Buffer.from(data);
  const chunk = Buffer.alloc(12 + dataBuffer.length);
  chunk.writeUInt32BE(dataBuffer.length, 0);
  typeBytes.copy(chunk, 4);
  dataBuffer.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([typeBytes, dataBuffer])) >>> 0, 8 + dataBuffer.length);
  return chunk;
}

function encodePng(size: number, pixels: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rowLength = size * 4;
  const raw = Buffer.alloc((rowLength + 1) * size);
  for (let row = 0; row < size; row++) {
    const offset = row * (rowLength + 1);
    raw[offset] = 0; // filter: none
    Buffer.from(pixels.buffer, pixels.byteOffset + row * rowLength, rowLength).copy(raw, offset + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A 32-bit BGRA bottom-up DIB with an AND mask, as stored inside an .ico file. */
function encodeIconBitmap(size: number, pixels: Uint8Array): Buffer {
  const maskStride = Math.ceil(size / 32) * 4;
  const maskLength = maskStride * size;
  const dib = Buffer.alloc(40 + size * size * 4 + maskLength);
  dib.writeUInt32LE(40, 0); // BITMAPINFOHEADER size
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8); // height includes the AND mask
  dib.writeUInt16LE(1, 12); // planes
  dib.writeUInt16LE(32, 14); // bits per pixel
  dib.writeUInt32LE(size * size * 4 + maskLength, 20);
  const pixelsOffset = 40;
  const maskOffset = pixelsOffset + size * size * 4;
  for (let row = 0; row < size; row++) {
    const sourceRow = size - 1 - row;
    for (let column = 0; column < size; column++) {
      const source = (sourceRow * size + column) * 4;
      const target = pixelsOffset + (row * size + column) * 4;
      dib[target] = pixels[source + 2] ?? 0;
      dib[target + 1] = pixels[source + 1] ?? 0;
      dib[target + 2] = pixels[source] ?? 0;
      dib[target + 3] = pixels[source + 3] ?? 0;
      if ((pixels[source + 3] ?? 0) < 128) {
        const maskIndex = maskOffset + row * maskStride + (column >> 3);
        dib[maskIndex] = (dib[maskIndex] ?? 0) | (0x80 >> (column % 8));
      }
    }
  }
  return dib;
}

function encodeIco(images: ReadonlyArray<{ readonly size: number; readonly pixels: Uint8Array }>): Buffer {
  const bitmaps = images.map((image) => encodeIconBitmap(image.size, image.pixels));
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const entry = 6 + index * 16;
    header[entry] = image.size >= 256 ? 0 : image.size;
    header[entry + 1] = image.size >= 256 ? 0 : image.size;
    header.writeUInt16LE(1, entry + 4); // planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    const bitmap = bitmaps[index];
    const length = bitmap?.length ?? 0;
    header.writeUInt32LE(length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += length;
  });
  return Buffer.concat([header, ...bitmaps]);
}

const root = join(import.meta.dirname, "..");
const rendered = new Map<number, Uint8Array>();
for (const size of [16, 32, 48, 64, 128, 256, 512]) rendered.set(size, render(size));

function pixelsFor(size: number): Uint8Array {
  const pixels = rendered.get(size);
  if (pixels === undefined) throw new Error(`Icon size ${size} was not rendered`);
  return pixels;
}

await mkdir(join(root, "build", "icons"), { recursive: true });
await mkdir(join(root, "packaging", "aur"), { recursive: true });
for (const size of [16, 32, 48, 64, 128, 256, 512]) {
  await writeFile(join(root, "build", "icons", `${size}x${size}.png`), encodePng(size, pixelsFor(size)));
}
await writeFile(join(root, "build", "icon.png"), encodePng(512, pixelsFor(512)));
await writeFile(join(root, "packaging", "aur", "ghosthands.png"), encodePng(512, pixelsFor(512)));
await writeFile(
  join(root, "build", "icon.ico"),
  encodeIco([16, 32, 48, 64, 128, 256].map((size) => ({ size, pixels: pixelsFor(size) }))),
);
console.error("App icons written to build/icon.ico, build/icon.png, build/icons/ and packaging/aur/ghosthands.png.");
