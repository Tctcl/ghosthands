import { describe, expect, it } from "vitest";
import { describeAx, elementOf, lineOf, valueOf, type AxNode, type Item } from "./snapshot.js";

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
    const typed = (length: number) => lineOf({ ...item, role: "textbox", ...valueOf("a".repeat(length)) });
    expect(typed(200)).not.toContain("cut");
    // Two long texts with the same beginning must not look the same.
    expect(typed(231)).toMatch(/a" \(cut, 231 characters\)$/);
    expect(typed(231)).not.toBe(typed(297));
    expect(lineOf({ ...item, role: "textbox", secret: true, ...valueOf("a".repeat(231)) })).not.toContain("231");
    expect(elementOf(item)).toEqual({ ref: 3, role: "link", name: "Next page", address: "https://example.com/next?q=1" });
  });
});
