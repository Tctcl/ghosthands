import type { DualCameraFacing } from "../../shared/dual-camera.js";

export const AVC_BUFFER_FLAG_KEY_FRAME = 1;
export const AVC_BUFFER_FLAG_CODEC_CONFIG = 2;
export const DUAL_CAMERA_PACKET_HEADER_BYTES = 16;
export const MAX_DUAL_CAMERA_PACKET_BYTES = 32 * 1024 * 1024;

export interface DualCameraPacket {
  readonly type: "config" | "frame";
  readonly facing: DualCameraFacing;
  readonly key: boolean;
  readonly pts: number;
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/**
 * Parses the private big-endian wire format:
 * int32 MediaCodec flags, int64 presentation timestamp (µs), int32 byte length, payload.
 */
export class DualCameraWireParser {
  private buffered = Buffer.alloc(0);
  private width: number;
  private height: number;

  constructor(
    private readonly facing: DualCameraFacing,
    width: number,
    height: number,
  ) {
    this.width = width;
    this.height = height;
  }

  /** Updates the size attached to following packets, after a restart with another video size. */
  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  feed(chunk: Uint8Array): DualCameraPacket[] {
    if (chunk.length > 0) this.buffered = Buffer.concat([this.buffered, Buffer.from(chunk)]);
    const packets: DualCameraPacket[] = [];
    while (this.buffered.length >= DUAL_CAMERA_PACKET_HEADER_BYTES) {
      const flags = this.buffered.readInt32BE(0);
      const ptsBigInt = this.buffered.readBigInt64BE(4);
      const length = this.buffered.readInt32BE(12);
      if (length < 0 || length > MAX_DUAL_CAMERA_PACKET_BYTES) {
        this.buffered = Buffer.alloc(0);
        throw new Error("The phone sent an invalid dual-camera packet length.");
      }
      if (this.buffered.length < DUAL_CAMERA_PACKET_HEADER_BYTES + length) break;
      const data = this.buffered.subarray(DUAL_CAMERA_PACKET_HEADER_BYTES, DUAL_CAMERA_PACKET_HEADER_BYTES + length);
      this.buffered = this.buffered.subarray(DUAL_CAMERA_PACKET_HEADER_BYTES + length);
      if (length === 0) continue;
      const pts = Number(ptsBigInt);
      if (!Number.isSafeInteger(pts) || pts < 0) throw new Error("The phone sent an invalid dual-camera timestamp.");
      const config = (flags & AVC_BUFFER_FLAG_CODEC_CONFIG) !== 0;
      packets.push({
        type: config ? "config" : "frame",
        facing: this.facing,
        key: config || (flags & AVC_BUFFER_FLAG_KEY_FRAME) !== 0,
        pts,
        data: Uint8Array.from(data),
        width: this.width,
        height: this.height,
      });
    }
    return packets;
  }
}
