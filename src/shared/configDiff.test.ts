import { describe, expect, it } from "vitest";
import { diffConfig, diffHasChanges } from "./configDiff.js";

describe("config diff", () => {
  it("marks added and removed lines with line numbers", () => {
    const before = ['{', '  "a": 1,', '  "old": true', '}', ""].join("\n");
    const after = ['{', '  "a": 1,', '  "new": true', '}', ""].join("\n");
    const rows = diffConfig(before, after);
    expect(rows).toEqual([
      { kind: "context", text: "{", oldLine: 1, newLine: 1 },
      { kind: "context", text: '  "a": 1,', oldLine: 2, newLine: 2 },
      { kind: "removed", text: '  "old": true', oldLine: 3 },
      { kind: "added", text: '  "new": true', newLine: 3 },
      { kind: "context", text: "}", oldLine: 4, newLine: 4 },
    ]);
    expect(diffHasChanges(rows)).toBe(true);
  });

  it("shows the whole new file when there was no previous config", () => {
    const rows = diffConfig(undefined, '{\n  "mcpServers": {}\n}\n');
    expect(rows.map((row) => [row.kind, row.text])).toEqual([
      ["added", "{"],
      ["added", '  "mcpServers": {}'],
      ["added", "}"],
    ]);
    expect(diffHasChanges(rows)).toBe(true);
  });

  it("shows the removed lines when a file becomes empty or loses a section", () => {
    const before = 'a = 1\nb = 2\n';
    const after = "";
    const rows = diffConfig(before, after);
    expect(rows.map((row) => [row.kind, row.text])).toEqual([
      ["removed", "a = 1"],
      ["removed", "b = 2"],
    ]);
  });

  it("collapses unchanged lines away from a change into a gap row", () => {
    const before = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");
    const changed = before.replace("line 1", "line one");
    const rows = diffConfig(changed, before, 2);
    expect(rows[0]).toEqual({ kind: "removed", text: "line one", oldLine: 1 });
    expect(rows[1]).toEqual({ kind: "added", text: "line 1", newLine: 1 });
    expect(rows.some((row) => row.kind === "gap")).toBe(true);
    expect(rows.some((row) => row.text === "line 20")).toBe(false);
  });

  it("reports no changes for identical files", () => {
    const rows = diffConfig('{"a":1}\n', '{"a":1}\n');
    expect(rows).toEqual([]);
    expect(diffHasChanges(rows)).toBe(false);
  });

  it("handles CRLF saved files like LF files", () => {
    const rows = diffConfig('{\r\n  "a": 1\r\n}\r\n', '{\n  "a": 2\n}\n');
    expect(rows.some((row) => row.kind === "added" && row.text === '  "a": 2')).toBe(true);
    expect(rows.some((row) => row.kind === "removed" && row.text === '  "a": 1')).toBe(true);
  });
});
