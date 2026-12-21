/**
 * A small pure QR Code Model 2 encoder (byte mode, error correction level M,
 * versions 1 to 10). It is enough for Android's Wi-Fi ADB pairing payload
 * without adding a dependency. The algorithm follows ISO/IEC 18004.
 */
export interface QrCode {
  readonly version: number;
  readonly size: number;
  readonly modules: readonly (readonly boolean[])[];
}

const DATA_CODEWORDS = [16, 28, 44, 64, 86, 108, 124, 154, 182, 216] as const;
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26] as const;

interface BlockGroup {
  readonly count: number;
  readonly dataCodewords: number;
}

const BLOCK_LAYOUTS: readonly (readonly BlockGroup[])[] = [
  [{ count: 1, dataCodewords: 16 }],
  [{ count: 1, dataCodewords: 28 }],
  [{ count: 1, dataCodewords: 44 }],
  [{ count: 2, dataCodewords: 32 }],
  [{ count: 2, dataCodewords: 43 }],
  [{ count: 4, dataCodewords: 27 }],
  [{ count: 4, dataCodewords: 31 }],
  [
    { count: 2, dataCodewords: 38 },
    { count: 2, dataCodewords: 39 },
  ],
  [
    { count: 3, dataCodewords: 36 },
    { count: 2, dataCodewords: 37 },
  ],
  [
    { count: 4, dataCodewords: 43 },
    { count: 1, dataCodewords: 44 },
  ],
];

const ALIGNMENT_POSITIONS: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

function gfMultiply(a: number, b: number): number {
  let x = a;
  let y = b;
  let result = 0;
  while (y > 0) {
    if ((y & 1) !== 0) result ^= x;
    y >>>= 1;
    x <<= 1;
    if ((x & 0x100) !== 0) x ^= 0x11d;
  }
  return result & 0xff;
}

const EXP = Array.from({ length: 512 }, () => 0);
{
  let value = 1;
  for (let index = 0; index < 255; index += 1) {
    EXP[index] = value;
    value = gfMultiply(value, 2);
  }
  for (let index = 255; index < 512; index += 1) {
    EXP[index] = EXP[index - 255] ?? 0;
  }
}

const GENERATOR_CACHE = new Map<number, readonly number[]>();

function rsGenerator(degree: number): readonly number[] {
  const cached = GENERATOR_CACHE.get(degree);
  if (cached !== undefined) return cached;
  let generator: number[] = [1];
  for (let index = 0; index < degree; index += 1) {
    const root = EXP[index] ?? 0;
    const next = Array.from({ length: generator.length + 1 }, () => 0);
    for (let term = 0; term < generator.length; term += 1) {
      const coefficient = generator[term] ?? 0;
      next[term] = (next[term] ?? 0) ^ coefficient;
      next[term + 1] = (next[term + 1] ?? 0) ^ gfMultiply(coefficient, root);
    }
    generator = next;
  }
  GENERATOR_CACHE.set(degree, generator);
  return generator;
}

function rsRemainder(data: readonly number[], degree: number): number[] {
  const generator = rsGenerator(degree);
  const remainder = Array.from({ length: degree }, () => 0);
  for (const byte of data) {
    const factor = byte ^ (remainder[0] ?? 0);
    for (let index = 0; index < degree - 1; index += 1) {
      remainder[index] = remainder[index + 1] ?? 0;
    }
    remainder[degree - 1] = 0;
    for (let index = 0; index < degree; index += 1) {
      remainder[index] = (remainder[index] ?? 0) ^ gfMultiply(generator[index + 1] ?? 0, factor);
    }
  }
  return remainder;
}

function appendBits(bits: number[], value: number, length: number): void {
  for (let index = length - 1; index >= 0; index -= 1) {
    bits.push((value >>> index) & 1);
  }
}

function formatBits(mask: number): number {
  const data = (0 << 3) | mask; // Error correction level M has format bits 00.
  let remainder = data;
  for (let index = 0; index < 10; index += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function versionBits(version: number): number {
  let remainder = version;
  for (let index = 0; index < 12; index += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  }
  return (version << 12) | remainder;
}

function bitAt(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

function maskApplies(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function penaltyScore(matrix: readonly (readonly boolean[])[]): number {
  const size = matrix.length;
  const get = (row: number, col: number): boolean => matrix[row]?.[col] ?? false;
  let score = 0;

  const scoreRun = (run: number): void => {
    if (run >= 5) score += 3 + (run - 5);
  };
  for (let row = 0; row < size; row += 1) {
    let run = 1;
    for (let col = 1; col < size; col += 1) {
      if (get(row, col) === get(row, col - 1)) {
        run += 1;
      } else {
        scoreRun(run);
        run = 1;
      }
    }
    scoreRun(run);
  }
  for (let col = 0; col < size; col += 1) {
    let run = 1;
    for (let row = 1; row < size; row += 1) {
      if (get(row, col) === get(row - 1, col)) {
        run += 1;
      } else {
        scoreRun(run);
        run = 1;
      }
    }
    scoreRun(run);
  }

  for (let row = 0; row < size - 1; row += 1) {
    for (let col = 0; col < size - 1; col += 1) {
      const first = get(row, col);
      if (first === get(row, col + 1) && first === get(row + 1, col) && first === get(row + 1, col + 1)) {
        score += 3;
      }
    }
  }

  const patternA = [true, false, true, true, true, false, true, false, false, false, false];
  const patternB = [false, false, false, false, true, false, true, true, true, false, true];
  const matches = (values: readonly boolean[]): boolean => {
    let matchesA = true;
    let matchesB = true;
    for (let index = 0; index < 11; index += 1) {
      if (values[index] !== patternA[index]) matchesA = false;
      if (values[index] !== patternB[index]) matchesB = false;
    }
    return matchesA || matchesB;
  };
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col <= size - 11; col += 1) {
      const values: boolean[] = [];
      for (let offset = 0; offset < 11; offset += 1) values.push(get(row, col + offset));
      if (matches(values)) score += 40;
    }
  }
  for (let col = 0; col < size; col += 1) {
    for (let row = 0; row <= size - 11; row += 1) {
      const values: boolean[] = [];
      for (let offset = 0; offset < 11; offset += 1) values.push(get(row + offset, col));
      if (matches(values)) score += 40;
    }
  }

  let dark = 0;
  for (const row of matrix) {
    for (const cell of row) if (cell) dark += 1;
  }
  const total = size * size;
  if (total > 0) {
    const percent = (dark * 100) / total;
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  }
  return score;
}

/** Encodes text as a QR code with error correction level M. */
export function encodeQr(text: string): QrCode {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let candidate = 1; candidate <= 10; candidate += 1) {
    const countBits = candidate <= 9 ? 8 : 16;
    if (bytes.length >= 1 << countBits) continue;
    const dataCodewords = DATA_CODEWORDS[candidate - 1] ?? 0;
    const neededBits = 4 + countBits + bytes.length * 8;
    if (neededBits <= dataCodewords * 8) {
      version = candidate;
      break;
    }
  }
  if (version === 0) {
    throw new Error("The QR code payload is too long.");
  }

  const countBits = version <= 9 ? 8 : 16;
  const dataBits: number[] = [];
  appendBits(dataBits, 0b0100, 4);
  appendBits(dataBits, bytes.length, countBits);
  for (const byte of bytes) appendBits(dataBits, byte, 8);

  const dataCodewords = DATA_CODEWORDS[version - 1] ?? 0;
  const capacityBits = dataCodewords * 8;
  for (let index = 0; index < 4 && dataBits.length < capacityBits; index += 1) dataBits.push(0);
  while (dataBits.length % 8 !== 0) dataBits.push(0);

  const data: number[] = [];
  for (let index = 0; index < dataBits.length; index += 8) {
    let byte = 0;
    for (let bit = 0; bit < 8; bit += 1) byte = (byte << 1) | (dataBits[index + bit] ?? 0);
    data.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIndex = 0;
  while (data.length < dataCodewords) {
    data.push(padBytes[padIndex % 2] ?? 0xec);
    padIndex += 1;
  }

  const layout = BLOCK_LAYOUTS[version - 1] ?? [];
  const eccLength = ECC_PER_BLOCK[version - 1] ?? 0;
  const blocks: { data: number[]; ecc: number[] }[] = [];
  let offset = 0;
  for (const group of layout) {
    for (let count = 0; count < group.count; count += 1) {
      const blockData = data.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      blocks.push({ data: blockData, ecc: rsRemainder(blockData, eccLength) });
    }
  }
  const codewords: number[] = [];
  let maxDataLength = 0;
  for (const block of blocks) maxDataLength = Math.max(maxDataLength, block.data.length);
  for (let index = 0; index < maxDataLength; index += 1) {
    for (const block of blocks) {
      const value = block.data[index];
      if (value !== undefined) codewords.push(value);
    }
  }
  for (let index = 0; index < eccLength; index += 1) {
    for (const block of blocks) {
      const value = block.ecc[index];
      if (value !== undefined) codewords.push(value);
    }
  }

  const size = 21 + 4 * (version - 1);
  const base: boolean[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => false));

  const setFunction = (row: number, col: number, dark: boolean): void => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    const targetRow = base[row];
    const flagRow = isFunction[row];
    if (targetRow === undefined || flagRow === undefined) return;
    targetRow[col] = dark;
    flagRow[col] = true;
  };

  // Timing patterns.
  for (let index = 0; index < size; index += 1) {
    if (!(isFunction[6]?.[index] ?? false)) setFunction(6, index, index % 2 === 0);
    if (!(isFunction[index]?.[6] ?? false)) setFunction(index, 6, index % 2 === 0);
  }

  // Alignment patterns, skipping the three finder corners.
  const positions = ALIGNMENT_POSITIONS[version - 1] ?? [];
  const lastPosition = positions[positions.length - 1];
  for (const rowCenter of positions) {
    for (const colCenter of positions) {
      if (
        (rowCenter === 6 && colCenter === 6) ||
        (rowCenter === 6 && colCenter === lastPosition) ||
        (rowCenter === lastPosition && colCenter === 6)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const distance = Math.max(Math.abs(dr), Math.abs(dc));
          setFunction(rowCenter + dr, colCenter + dc, distance !== 1);
        }
      }
    }
  }

  // Finder patterns with their separators.
  const placeFinder = (top: number, left: number): void => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const row = top + dr;
        const col = left + dc;
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inside &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunction(row, col, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Reserve and draw the format information and dark module.
  const formatCoords: [number, number][] = [];
  for (let index = 0; index <= 5; index += 1) formatCoords.push([index, 8]);
  formatCoords.push([7, 8], [8, 8], [8, 7]);
  for (let index = 9; index < 15; index += 1) formatCoords.push([8, 14 - index]);
  for (let index = 0; index < 8; index += 1) formatCoords.push([8, size - 1 - index]);
  for (let index = 8; index < 15; index += 1) formatCoords.push([size - 15 + index, 8]);
  formatCoords.push([size - 8, 8]);
  for (const [row, col] of formatCoords) setFunction(row, col, false);

  const drawFormat = (matrix: boolean[][], mask: number): void => {
    const bits = formatBits(mask);
    const set = (row: number, col: number, dark: boolean): void => {
      const targetRow = matrix[row];
      if (targetRow !== undefined) targetRow[col] = dark;
    };
    for (let index = 0; index <= 5; index += 1) set(index, 8, bitAt(bits, index));
    set(7, 8, bitAt(bits, 6));
    set(8, 8, bitAt(bits, 7));
    set(8, 7, bitAt(bits, 8));
    for (let index = 9; index < 15; index += 1) set(8, 14 - index, bitAt(bits, index));
    for (let index = 0; index < 8; index += 1) set(8, size - 1 - index, bitAt(bits, index));
    for (let index = 8; index < 15; index += 1) set(size - 15 + index, 8, bitAt(bits, index));
    set(size - 8, 8, true);
  };
  drawFormat(base, 0);

  if (version >= 7) {
    const bits = versionBits(version);
    for (let index = 0; index < 18; index += 1) {
      const dark = bitAt(bits, index);
      const row = Math.floor(index / 3);
      const col = size - 11 + (index % 3);
      setFunction(row, col, dark);
      setFunction(col, row, dark);
    }
  }

  // Place data codewords in the two-column zigzag, skipping column 6.
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let offsetCol = 0; offsetCol < 2; offsetCol += 1) {
        const col = right - offsetCol;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vertical : vertical;
        if (isFunction[row]?.[col] === true) continue;
        const targetRow = base[row];
        if (targetRow === undefined) continue;
        let dark = false;
        if (bitIndex < codewords.length * 8) {
          const byte = codewords[bitIndex >>> 3] ?? 0;
          dark = ((byte >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex += 1;
        }
        targetRow[col] = dark;
      }
    }
  }

  let bestMatrix: boolean[][] = base.map((row) => [...row]);
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = base.map((row) => [...row]);
    for (let row = 0; row < size; row += 1) {
      const flagRow = isFunction[row];
      const candidateRow = candidate[row];
      if (flagRow === undefined || candidateRow === undefined) continue;
      for (let col = 0; col < size; col += 1) {
        if (flagRow[col] !== true && maskApplies(mask, row, col)) {
          candidateRow[col] = !(candidateRow[col] ?? false);
        }
      }
    }
    drawFormat(candidate, mask);
    const score = penaltyScore(candidate);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMatrix = candidate;
    }
  }

  return {
    version,
    size,
    modules: bestMatrix.map((row) => row.map((cell) => cell === true)),
  };
}

/** SVG path data for the dark modules, with the standard four-module quiet zone. */
export function qrSvgPath(qr: QrCode, quietZone = 4): string {
  let path = "";
  for (let row = 0; row < qr.size; row += 1) {
    const moduleRow = qr.modules[row];
    if (moduleRow === undefined) continue;
    for (let col = 0; col < qr.size; col += 1) {
      if (moduleRow[col] === true) {
        path += `M${col + quietZone} ${row + quietZone}h1v1h-1z`;
      }
    }
  }
  return path;
}
