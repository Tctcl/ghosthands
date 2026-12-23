import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "../../shared/agents.js";
import { evidenceIdSchema } from "../../shared/evidence.js";
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_PICTURES,
  EvidenceStore,
} from "./evidence.js";

function entry(id: string, agentName = "claude-code"): ActivityEntry {
  return {
    id,
    time: "2026-12-23T10:00:00.000Z",
    agentName,
    slot: 1,
    actor: "agent",
    serial: "SERIAL1",
    display: "main",
    deviceName: "Pixel 8",
    tool: "screenshot",
    summary: "took a screenshot",
    ok: true,
  };
}

function jpeg(fill: number, size = 4): Uint8Array {
  return new Uint8Array(size).fill(fill);
}

describe("EvidenceStore", () => {
  it("keeps the exact JPEG by activity entry id and returns its metadata", () => {
    const store = new EvidenceStore();
    const bytes = jpeg(0xab);
    expect(store.keep(entry("11111111-1111-4111-8111-111111111111"), bytes)).toBe(true);
    const stored = store.get("11111111-1111-4111-8111-111111111111");
    expect(stored?.jpeg).toEqual(bytes);
    expect(stored).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      agentName: "claude-code",
      slot: 1,
      actor: "agent",
      serial: "SERIAL1",
      display: "main",
      deviceName: "Pixel 8",
      time: "2026-12-23T10:00:00.000Z",
    });
    expect(store.count).toBe(1);
    expect(store.bytes).toBe(4);
  });

  it("keeps only the newest 60 pictures and drops the oldest", () => {
    expect(EVIDENCE_MAX_PICTURES).toBe(60);
    const store = new EvidenceStore();
    for (let i = 0; i < 65; i++) {
      store.keep(entry(`entry-${i}`), jpeg(i % 256));
    }
    expect(store.count).toBe(60);
    expect(store.get("entry-0")).toBeUndefined();
    expect(store.get("entry-4")).toBeUndefined();
    expect(store.get("entry-5")?.jpeg[0]).toBe(5);
    expect(store.get("entry-64")?.jpeg[0]).toBe(64);
  });

  it("keeps at most 40 MB of pictures and drops the oldest to make room", () => {
    expect(EVIDENCE_MAX_BYTES).toBe(40 * 1024 * 1024);
    const store = new EvidenceStore({ maxBytes: 10 });
    expect(store.keep(entry("a-first"), jpeg(1, 4))).toBe(true);
    expect(store.keep(entry("b-second"), jpeg(2, 4))).toBe(true);
    expect(store.keep(entry("c-third"), jpeg(3, 4))).toBe(true);
    expect(store.count).toBe(2);
    expect(store.bytes).toBe(8);
    expect(store.get("a-first")).toBeUndefined();
    expect(store.get("b-second")?.jpeg[0]).toBe(2);
    expect(store.get("c-third")?.jpeg[0]).toBe(3);
  });

  it("does not keep a single picture larger than the total limit", () => {
    const store = new EvidenceStore({ maxBytes: 10 });
    expect(store.keep(entry("small"), jpeg(1, 4))).toBe(true);
    expect(store.keep(entry("huge"), jpeg(2, 11))).toBe(false);
    expect(store.count).toBe(1);
    expect(store.get("small")?.jpeg[0]).toBe(1);
    expect(store.get("huge")).toBeUndefined();
  });

  it("empties the store when cleared", () => {
    const store = new EvidenceStore();
    store.keep(entry("first"), jpeg(1));
    store.keep(entry("second"), jpeg(2));
    store.clear();
    expect(store.count).toBe(0);
    expect(store.bytes).toBe(0);
    expect(store.get("first")).toBeUndefined();
    expect(store.get("second")).toBeUndefined();
  });

  it("keeps nothing and empties the store when the setting is off", () => {
    const store = new EvidenceStore({ keep: false });
    expect(store.isKeeping()).toBe(false);
    expect(store.keep(entry("off"), jpeg(1))).toBe(false);
    expect(store.count).toBe(0);

    store.setKeep(true);
    expect(store.keep(entry("on"), jpeg(2))).toBe(true);
    expect(store.get("on")?.jpeg[0]).toBe(2);

    store.setKeep(false);
    expect(store.isKeeping()).toBe(false);
    expect(store.count).toBe(0);
    expect(store.bytes).toBe(0);
    expect(store.get("on")).toBeUndefined();
    expect(store.keep(entry("off-again"), jpeg(3))).toBe(false);
    expect(store.count).toBe(0);
  });

  it("replaces an entry with the same id instead of double-counting its bytes", () => {
    const store = new EvidenceStore();
    store.keep(entry("same"), jpeg(1, 6));
    store.keep(entry("same"), jpeg(2, 3));
    expect(store.count).toBe(1);
    expect(store.bytes).toBe(3);
    expect(store.get("same")?.jpeg[0]).toBe(2);
  });

  it("refuses entries without an id", () => {
    const store = new EvidenceStore();
    const { id: _id, ...withoutId } = entry("missing");
    void _id;
    expect(store.keep(withoutId, jpeg(1))).toBe(false);
    expect(store.count).toBe(0);
  });

  it("validates the id used by the window IPC calls", () => {
    expect(evidenceIdSchema.safeParse("11111111-1111-4111-8111-111111111111").success).toBe(true);
    expect(evidenceIdSchema.safeParse("../../etc/passwd").success).toBe(false);
    expect(evidenceIdSchema.safeParse("").success).toBe(false);
    expect(evidenceIdSchema.safeParse(42).success).toBe(false);
  });
});
