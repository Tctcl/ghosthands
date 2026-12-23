/** Splits an Annex-B H.264 byte stream into NAL units. */
function annexBNalUnits(data: Uint8Array): Uint8Array[] {
  const starts: { readonly offset: number; readonly length: number }[] = [];
  for (let offset = 0; offset + 2 < data.length; offset++) {
    if (data[offset] !== 0 || data[offset + 1] !== 0) continue;
    if (data[offset + 2] === 1) {
      starts.push({ offset, length: 3 });
      offset += 2;
    } else if (offset + 3 < data.length && data[offset + 2] === 0 && data[offset + 3] === 1) {
      starts.push({ offset, length: 4 });
      offset += 3;
    }
  }
  return starts.flatMap((start, index) => {
    const next = starts[index + 1];
    let end = next?.offset ?? data.length;
    while (end > start.offset + start.length && data[end - 1] === 0) end--;
    const unit = data.slice(start.offset + start.length, end);
    return unit.length === 0 ? [] : [unit];
  });
}

function writeLength(target: Uint8Array, offset: number, length: number): void {
  target[offset] = (length >>> 24) & 0xff;
  target[offset + 1] = (length >>> 16) & 0xff;
  target[offset + 2] = (length >>> 8) & 0xff;
  target[offset + 3] = length & 0xff;
}

/** Builds the AVCDecoderConfigurationRecord WebCodecs requires from MediaCodec's SPS/PPS. */
export function avcDecoderConfiguration(data: Uint8Array): Uint8Array {
  const units = annexBNalUnits(data);
  const sps = units.find((unit) => unit[0] !== undefined && (unit[0] & 0x1f) === 7);
  const pps = units.find((unit) => unit[0] !== undefined && (unit[0] & 0x1f) === 8);
  if (sps === undefined || pps === undefined || sps.length < 4) {
    throw new Error("The phone sent an incomplete H.264 configuration.");
  }
  if (sps.length > 0xffff || pps.length > 0xffff) {
    throw new Error("The phone sent an oversized H.264 configuration.");
  }

  const description = new Uint8Array(11 + sps.length + pps.length);
  let offset = 0;
  description[offset++] = 1;
  description[offset++] = sps[1] ?? 0;
  description[offset++] = sps[2] ?? 0;
  description[offset++] = sps[3] ?? 0;
  description[offset++] = 0xff; // Four-byte NAL-unit lengths.
  description[offset++] = 0xe1; // One SPS.
  description[offset++] = (sps.length >>> 8) & 0xff;
  description[offset++] = sps.length & 0xff;
  description.set(sps, offset);
  offset += sps.length;
  description[offset++] = 1; // One PPS.
  description[offset++] = (pps.length >>> 8) & 0xff;
  description[offset++] = pps.length & 0xff;
  description.set(pps, offset);
  return description;
}

/** Converts Annex-B access units to the length-prefixed AVC format used with an avcC description. */
export function avcSample(data: Uint8Array): Uint8Array {
  const units = annexBNalUnits(data);
  if (units.length === 0) throw new Error("The phone sent an empty H.264 frame.");
  const sample = new Uint8Array(units.reduce((length, unit) => length + 4 + unit.length, 0));
  let offset = 0;
  for (const unit of units) {
    writeLength(sample, offset, unit.length);
    offset += 4;
    sample.set(unit, offset);
    offset += unit.length;
  }
  return sample;
}
