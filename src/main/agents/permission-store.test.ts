import { describe, expect, it } from "vitest";
import type { PersistentPermission } from "../../shared/agents.js";
import {
  PermissionStore,
  parsePermissions,
  serializePermissions,
  type PermissionFile,
} from "./permission-store.js";

function memoryFile(initial?: string): PermissionFile & { text: string | undefined } {
  const file = {
    text: initial,
    read: () => file.text,
    write: (text: string) => {
      file.text = text;
    },
  };
  return file;
}

const now = () => new Date("2026-12-21T12:00:00.000Z");

describe("PermissionStore", () => {
  it("grants once per agent, device and capability and implies view from control", () => {
    const file = memoryFile();
    const store = new PermissionStore(file, now);
    const grant = store.grant("nightly-check", "SERIAL1", "Pixel 8", "control");
    expect(grant).toMatchObject({
      agentName: "nightly-check",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "control",
      created: "2026-12-21T12:00:00.000Z",
    });
    expect(grant.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(store.grant("nightly-check", "SERIAL1", "Pixel 8", "control")).toEqual(grant);
    expect(store.allows("nightly-check", "SERIAL1", "control")).toBe(true);
    expect(store.allows("nightly-check", "SERIAL1", "view")).toBe(true);
    expect(store.allows("nightly-check", "SERIAL2", "control")).toBe(false);
    expect(store.allows("other", "SERIAL1", "control")).toBe(false);
  });

  it("persists grants and reloads them from JSON", () => {
    const file = memoryFile();
    const store = new PermissionStore(file, now);
    const a = store.grant("ci", "SERIAL1", "Pixel 8", "view");
    store.grant("ci", "SERIAL1", "Pixel 8", "clipboard");
    const loaded = new PermissionStore(file, now);
    expect(loaded.list()).toEqual(store.list());
    expect(loaded.allows("ci", "SERIAL1", "view")).toBe(true);
    expect(loaded.allows("ci", "SERIAL1", "clipboard")).toBe(true);
    expect(loaded.find(a.id)).toEqual(a);
  });

  it("revokes one grant or all grants for an agent", () => {
    const file = memoryFile();
    const store = new PermissionStore(file, now);
    const view = store.grant("ci", "SERIAL1", "Pixel 8", "view");
    const control = store.grant("ci", "SERIAL1", "Pixel 8", "control");
    store.grant("other", "SERIAL1", "Pixel 8", "view");
    expect(store.revoke("missing")).toBeUndefined();
    expect(store.revoke(view.id)).toEqual(view);
    // Control still implies view.
    expect(store.allows("ci", "SERIAL1", "view")).toBe(true);
    expect(store.revoke(control.id)).toEqual(control);
    expect(store.allows("ci", "SERIAL1", "view")).toBe(false);
    expect(store.revokeAgent("ci")).toBe(0);
    store.grant("ci", "SERIAL1", "Pixel 8", "clipboard");
    expect(store.revokeAgent("ci")).toBe(1);
    expect(store.revokeAgent("ci")).toBe(0);
    expect(store.allows("other", "SERIAL1", "view")).toBe(true);
  });

  it("ignores a broken permissions file", () => {
    expect(parsePermissions("{ broken")).toEqual([]);
    expect(parsePermissions(JSON.stringify([{ id: "not-a-uuid" }]))).toEqual([]);
    const good: PersistentPermission = {
      id: "11111111-1111-4111-8111-111111111111",
      agentName: "ci",
      serial: "SERIAL1",
      deviceName: "Pixel 8",
      capability: "view",
      created: "2026-12-21T12:00:00.000Z",
    };
    expect(parsePermissions(serializePermissions([good]))).toEqual([good]);
  });
});
