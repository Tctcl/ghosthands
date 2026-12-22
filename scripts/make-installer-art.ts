// Draws the Windows NSIS artwork from the brand shapes in docs/brand/: installer
// sidebar (164x314), uninstaller sidebar (164x314), header (150x57), and the
// installer/uninstaller icons. Plain Node APIs, so no image tool is needed.
// Run with Node's built-in TypeScript support: node scripts/make-installer-art.ts
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

type Rgb = readonly [number, number, number];

const NIGHT: Rgb = [15, 17, 21];
const MINT: Rgb = [124, 242, 196];
const SUPERSAMPLE = 4;

const SIDEBAR_WIDTH = 164;
const SIDEBAR_HEIGHT = 314;
const HEADER_WIDTH = 150;
const HEADER_HEIGHT = 57;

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

/** The ghost body in docs/brand: half-circle top, straight sides and three feet. */
function inGhost(x: number, y: number): boolean {
  if (y <= 38 && inDisk(x, y, 32, 38, 18)) return true;
  if (inRect(x, y, 14, 38, 36, 14)) return true;
  return inDisk(x, y, 20, 52, 6) || inDisk(x, y, 32, 52, 6) || inDisk(x, y, 44, 52, 6);
}

/** The mark from docs/brand/ghosthands-mark-on-dark.svg (viewBox 0 0 64 64). */
function inMark(x: number, y: number): boolean {
  return (
    inRoundedRect(x, y, 20, 5, 10, 30, 5) ||
    inDisk(x, y, 37.5, 22.5, 5.5) ||
    inDisk(x, y, 46, 27.5, 5) ||
    inGhost(x, y)
  );
}

function markColor(x: number, y: number): Rgb | null {
  if (!inMark(x, y)) return null;
  if (inEllipse(x, y, 27, 40, 2.6, 3.6) || inEllipse(x, y, 37, 40, 2.6, 3.6)) return NIGHT;
  return MINT;
}

/** The app icon tile from docs/brand/ghosthands-app-icon.svg (viewBox 0 0 64 64). */
function iconColor(x: number, y: number): Rgb | null {
  if (!inRoundedRect(x, y, 0, 0, 64, 64, 14)) return null;
  const gx = (x - 6) / 0.8;
  const gy = (y - 7) / 0.8;
  const mark = inMark(gx, gy);
  if (!mark) return NIGHT;
  if (inEllipse(gx, gy, 27, 40, 2.6, 3.6) || inEllipse(gx, gy, 37, 40, 2.6, 3.6)) return NIGHT;
  return MINT;
}

interface MarkPlacement {
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly scale: number;
}

/** Renders an RGB image with the mark centred at a scale, antialiased against the Night ground. */
function renderMarkPanel(placement: MarkPlacement): Uint8Array {
  const pixels = new Uint8Array(placement.width * placement.height * 3);
  const total = SUPERSAMPLE * SUPERSAMPLE;
  for (let py = 0; py < placement.height; py++) {
    for (let px = 0; px < placement.width; px++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = px + (sx + 0.5) / SUPERSAMPLE;
          const y = py + (sy + 0.5) / SUPERSAMPLE;
          const mx = 32 + (x - placement.centerX) / placement.scale;
          const my = 31.5 + (y - placement.centerY) / placement.scale;
          const color = markColor(mx, my) ?? NIGHT;
          red += color[0];
          green += color[1];
          blue += color[2];
        }
      }
      const index = (py * placement.width + px) * 3;
      pixels[index] = Math.round(red / total);
      pixels[index + 1] = Math.round(green / total);
      pixels[index + 2] = Math.round(blue / total);
    }
  }
  return pixels;
}

function renderIcon(size: number): Uint8Array {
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
          const color = iconColor(x, y);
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

/** Uncompressed 24-bit BMP, bottom-up, accepted by NSIS MUI bitmaps. */
function encodeBmp(width: number, height: number, pixels: Uint8Array): Buffer {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const imageSize = rowSize * height;
  const file = Buffer.alloc(54 + imageSize);
  file.write("BM", 0, "ascii");
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  file.writeUInt32LE(imageSize, 34);
  file.writeInt32LE(2835, 38);
  file.writeInt32LE(2835, 42);
  for (let row = 0; row < height; row++) {
    const sourceY = height - 1 - row;
    const rowOffset = 54 + row * rowSize;
    for (let column = 0; column < width; column++) {
      const source = (sourceY * width + column) * 3;
      const target = rowOffset + column * 3;
      file[target] = pixels[source + 2] ?? 0;
      file[target + 1] = pixels[source + 1] ?? 0;
      file[target + 2] = pixels[source] ?? 0;
    }
  }
  return file;
}

/** A 32-bit BGRA bottom-up DIB with an AND mask, as stored inside an .ico file. */
function encodeIconBitmap(size: number, pixels: Uint8Array): Buffer {
  const maskStride = Math.ceil(size / 32) * 4;
  const maskLength = maskStride * size;
  const dib = Buffer.alloc(40 + size * size * 4 + maskLength);
  dib.writeUInt32LE(40, 0);
  dib.writeInt32LE(size, 4);
  dib.writeInt32LE(size * 2, 8);
  dib.writeUInt16LE(1, 12);
  dib.writeUInt16LE(32, 14);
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
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    const bitmap = bitmaps[index];
    const length = bitmap?.length ?? 0;
    header.writeUInt32LE(length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += length;
  });
  return Buffer.concat([header, ...bitmaps]);
}

const sidebarPixels = renderMarkPanel({
  width: SIDEBAR_WIDTH,
  height: SIDEBAR_HEIGHT,
  centerX: SIDEBAR_WIDTH / 2,
  centerY: 146,
  scale: 2.2,
});
const headerPixels = renderMarkPanel({
  width: HEADER_WIDTH,
  height: HEADER_HEIGHT,
  centerX: 119,
  centerY: HEADER_HEIGHT / 2,
  scale: 0.72,
});

const iconSizes = [16, 24, 32, 48, 64, 128, 256];
const renderedIcons = new Map<number, Uint8Array>();
for (const size of iconSizes) renderedIcons.set(size, renderIcon(size));

function iconPixels(size: number): Uint8Array {
  const pixels = renderedIcons.get(size);
  if (pixels === undefined) throw new Error(`Icon size ${size} was not rendered`);
  return pixels;
}

const root = join(import.meta.dirname, "..");
const outDir = join(root, "build", "nsis");
await mkdir(outDir, { recursive: true });
await writeFile(join(outDir, "installerSidebar.bmp"), encodeBmp(SIDEBAR_WIDTH, SIDEBAR_HEIGHT, sidebarPixels));
await writeFile(join(outDir, "uninstallerSidebar.bmp"), encodeBmp(SIDEBAR_WIDTH, SIDEBAR_HEIGHT, sidebarPixels));
await writeFile(join(outDir, "installerHeader.bmp"), encodeBmp(HEADER_WIDTH, HEADER_HEIGHT, headerPixels));
const iconImages = iconSizes.map((size) => ({ size, pixels: iconPixels(size) }));
await writeFile(join(outDir, "installerIcon.ico"), encodeIco(iconImages));
await writeFile(join(outDir, "uninstallerIcon.ico"), encodeIco(iconImages));
console.error(
  "Installer art written to build/nsis/: installerSidebar.bmp, uninstallerSidebar.bmp, installerHeader.bmp, installerIcon.ico, uninstallerIcon.ico.",
);
