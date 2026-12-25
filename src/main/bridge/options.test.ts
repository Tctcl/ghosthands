import { describe, expect, it } from "vitest";
import { agentLauncher, parseBridgeOptions } from "./options.js";

describe("bridge options", () => {
  it("reads back what the launcher writes", () => {
    const launcher = agentLauncher({ program: "app.exe", script: "bridge.js", toolsFile: "C:\\my data\\tools.json", launch: ["C:\\repo", "--user-data-dir=C:\\x"] });
    expect(launcher.command).toBe("app.exe");
    expect(parseBridgeOptions(launcher.args.slice(1), "http://127.0.0.1:47998/mcp")).toEqual({
      port: 47998,
      toolsFile: "C:\\my data\\tools.json",
      launch: ["C:\\repo", "--user-data-dir=C:\\x"],
    });
  });

  it("never sends the token to another computer", () => {
    expect(() => parseBridgeOptions(["--tools", "t"], "http://example.com:47110/mcp")).toThrow(/127\.0\.0\.1/);
    expect(() => parseBridgeOptions([], undefined)).toThrow(/Set this agent up again/);
  });
});
