import { describe, expect, it } from "vitest";
import { ACTIONS } from "../../shared/actions/registry.js";
import { usageText } from "../../shared/tokens.js";
import { listedTools, moreToolsText, resultTokens } from "./tool-list.js";

describe("the tools agents see", () => {
  it("explains single tools on request", () => {
    const answer = moreToolsText(["list_macros", "nonsense"]);
    expect(answer).toContain("list_macros: ");
    expect(answer).toContain("nonsense: there is no such tool.");
  });

  it("keeps what an agent needs to fill in a call", () => {
    const tap = listedTools(false).find(({ name }) => name === "tap");
    expect(tap?.inputSchema.required).toEqual(expect.arrayContaining(["x", "y"]));
    expect(JSON.stringify(tap)).not.toContain("$schema");
  });

  it("keeps every more_tools answer under 5000 characters and says last saves what was just done first", () => {
    const over = ACTIONS.filter((action) => moreToolsText([action.id]).length >= 5000).map((action) => action.id);
    expect(over).toEqual([]);
    const macros = moreToolsText(["save_macro", "run_macro", "list_macros", "export_macro"]);
    expect(macros.length).toBeLessThan(5000);
    const save = moreToolsText(["save_macro"]);
    expect(save).toMatch(/^save_macro: Saves a macro made by you\. You did something that will be needed again: save it with last\./);
    expect(save).toContain("Example:");
    expect(save).toContain("Kinds:");
  });

  it("estimates text and pictures", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x05, 0x00, 0x02, 0x4f, 3, 0, 0, 0]);
    expect(resultTokens({ content: [{ type: "text", text: "12345678" }] })).toBe(2);
    expect(resultTokens({ content: [{ type: "image", mimeType: "image/jpeg", data: jpeg.toString("base64") }] })).toBe(Math.ceil((591 * 1280) / 750));
    expect(usageText({ calls: 1, tokens: 1234 })).toBe("1 call, about 1,200 tokens");
  });
});

describe("the short tool list", () => {
  it("puts phone_act next to ui_tree and keeps the list from growing", () => {
    const tools = listedTools(false);
    const names = tools.map((tool) => tool.name);
    expect(names[names.indexOf("ui_tree") + 1]).toBe("phone_act");
    const phoneAct = tools.find((tool) => tool.name === "phone_act");
    expect(phoneAct?.description).toContain("Put every step you can see in one call");
    expect(phoneAct?.description).toContain("tap_element");
    expect(phoneAct?.description).toContain("single");
    expect(JSON.stringify(tools).length).toBeLessThanOrEqual(8976);
    const more = moreToolsText(undefined);
    expect(more).toContain("read_text");
    expect(more).toContain("achieve");
    expect(more).toContain("go_to");
  });
});

it("hides only the second name of a phone, never a device an agent has to fill in", () => {
  const schema = (name: string): string => JSON.stringify(listedTools(true).find((tool) => tool.name === name)?.inputSchema);
  expect(schema("run_macro")).toContain('"slot":{"type":"string"},"device":{"type":"string"}');
  expect(schema("save_macro")).toContain('"last":{"type":"object","properties":{"device":');
  expect(JSON.parse(schema("tap"))).not.toHaveProperty("properties.device");
});
