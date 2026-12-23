import { describe, expect, it } from "vitest";
import { settingsPagesFor, SETTINGS_PAGES } from "../settingsPages";

function pageIds(sharing: boolean): string[] {
  return settingsPagesFor({ sharing }).map((page) => page.id);
}

describe("settings pages", () => {
  it("lists Sharing after Updates only while sharing is available", () => {
    expect(pageIds(false)).not.toContain("sharing");
    const withSharing = pageIds(true);
    expect(withSharing).toContain("sharing");
    expect(withSharing[withSharing.indexOf("sharing") - 1]).toBe("updates");
    expect(SETTINGS_PAGES.length).toBe(pageIds(false).length + 1);
  });
});