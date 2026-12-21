/** H.264 helpers for feeding scrcpy's Annex-B stream to WebCodecs. */

function hex(n: number | undefined): string {
  return (n ?? 0).toString(16).padStart(2, "0");
}

/** The WebCodecs codec string ("avc1.PPCCLL") from a config packet holding the SPS, or undefined. */
export function avcCodecString(config: Uint8Array): string | undefined {
  for (let i = 0; i + 3 < config.length; i++) {
    const startCode3 = config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1;
    if (!startCode3) continue;
    const nal = i + 3;
    if (((config[nal] ?? 0) & 0x1f) === 7 && nal + 3 < config.length) {
      return `avc1.${hex(config[nal + 1])}${hex(config[nal + 2])}${hex(config[nal + 3])}`;
    }
  }
  return undefined;
}

export type VideoEvent =
  | { readonly type: "config"; readonly codec: string; readonly width: number; readonly height: number }
  | { readonly type: "frame"; readonly key: boolean; readonly pts: number; readonly data: Uint8Array };

/**
 * Turns parsed packets into what a decoder needs: a "config" whenever the stream
 * (re)starts, and frames with the SPS/PPS prepended to the first frame after it.
 */
export class VideoAssembler {
  private width = 0;
  private height = 0;
  private pendingConfig: Uint8Array | undefined;

  session(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  packet(packet: { config: boolean; keyFrame: boolean; pts: number; data: Uint8Array }): VideoEvent[] {
    if (packet.config) {
      this.pendingConfig = packet.data;
      const codec = avcCodecString(packet.data);
      return codec === undefined ? [] : [{ type: "config", codec, width: this.width, height: this.height }];
    }
    let data = packet.data;
    if (this.pendingConfig !== undefined) {
      const merged = new Uint8Array(this.pendingConfig.length + data.length);
      merged.set(this.pendingConfig);
      merged.set(data, this.pendingConfig.length);
      data = merged;
      this.pendingConfig = undefined;
    }
    return [{ type: "frame", key: packet.keyFrame, pts: packet.pts, data }];
  }
}
