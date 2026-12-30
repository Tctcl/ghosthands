import { describe, expect, it } from "vitest";
import { describeAx, elementOf, lineOf, type AxNode, type Item } from "./snapshot.js";

describe("browser snapshot link addresses", () => {
  it("reads a link address from the accessibility tree without changing the agent's list line", () => {
    const node: AxNode = {
      nodeId: "1",
      role: { value: "link" },
      name: { value: "Next page" },
      properties: [{ name: "url", value: { value: "https://example.com/next?q=1" } }],
      backendDOMNodeId: 7,
    };
    expect(describeAx(node)).toMatchObject({ role: "link", name: "Next page", address: "https://example.com/next?q=1" });
    const item: Item = {
      ref: 3,
      role: "link",
      name: "Next page",
      address: "https://example.com/next?q=1",
      states: [],
      frameId: "f",
      loaderId: "l",
      node: 7,
    };
    expect(lineOf(item)).toBe('3 link "Next page"');
    expect(lineOf({ ...item, role: "textbox", value: "a".repeat(199) })).not.toContain("cut");
    expect(lineOf({ ...item, role: "textbox", value: "a".repeat(200) })).toMatch(/a" \(cut here\)$/);
    expect(elementOf(item)).toEqual({ ref: 3, role: "link", name: "Next page", address: "https://example.com/next?q=1" });
  });
});
