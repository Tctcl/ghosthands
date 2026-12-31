import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalFlow, type Flow } from "../../shared/flows/format.js";
import { smallModelsFirstFlow } from "../../shared/flows/official.js";
import { flowFingerprint } from "./fingerprint.js";

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

describe("flowFingerprint", () => {
  it("is the sha256 of canonicalFlow", () => {
    expect(flowFingerprint(smallModelsFirstFlow)).toBe(sha256(canonicalFlow(smallModelsFirstFlow)));
    expect(flowFingerprint(smallModelsFirstFlow)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ignores titles and explicit defaults but changes when behaviour changes", () => {
    const first: Flow = {
      format: 1,
      id: "fingerprint",
      title: "First title",
      root: {
        id: "read",
        piece: "read_screen",
        title: "Read",
        settings: { wait_for_page: true },
      },
    };
    const renamed: Flow = {
      format: 1,
      id: "fingerprint",
      title: "Another title",
      root: { id: "read", piece: "read_screen", title: "Different" },
    };
    const changed: Flow = {
      ...first,
      root: { ...first.root, settings: { wait_for_page: false } },
    };
    expect(flowFingerprint(first)).toBe(flowFingerprint(renamed));
    expect(flowFingerprint(first)).not.toBe(flowFingerprint(changed));
    expect(flowFingerprint(changed)).toBe(sha256(canonicalFlow(changed)));
  });
});
