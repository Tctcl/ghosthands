import { describe, expect, it } from "vitest";
import { DEFAULT_MCP_URL, resolveBridgeConfig } from "./config.js";

describe("resolveBridgeConfig", () => {
  it("reads GHOSTHANDS_TOKEN and defaults to the local HTTP MCP endpoint", () => {
    expect(resolveBridgeConfig({ GHOSTHANDS_TOKEN: "gh_test" })).toEqual({
      url: DEFAULT_MCP_URL,
      token: "gh_test",
    });
  });

  it("accepts --token and --url arguments and the custom URL environment variable", () => {
    expect(
      resolveBridgeConfig({ GHOSTHANDS_MCP_URL: "http://localhost:48000/mcp" }, ["--token", "gh_arg"]),
    ).toEqual({
      url: "http://localhost:48000/mcp",
      token: "gh_arg",
    });
    expect(resolveBridgeConfig({}, ["--token=gh_eq", "--url=http://127.0.0.1:48001/mcp"])).toEqual({
      url: "http://127.0.0.1:48001/mcp",
      token: "gh_eq",
    });
  });

  it("rejects missing tokens, invalid URLs and non-loopback addresses", () => {
    expect(() => resolveBridgeConfig({})).toThrow(/GHOSTHANDS_TOKEN/);
    expect(() => resolveBridgeConfig({ GHOSTHANDS_TOKEN: "gh_test", GHOSTHANDS_MCP_URL: "not a url" })).toThrow(
      /not valid/,
    );
    expect(() => resolveBridgeConfig({ GHOSTHANDS_TOKEN: "gh_test", GHOSTHANDS_MCP_URL: "ftp://127.0.0.1/mcp" })).toThrow(
      /http/,
    );
    expect(() =>
      resolveBridgeConfig({ GHOSTHANDS_TOKEN: "gh_test", GHOSTHANDS_MCP_URL: "http://192.168.1.2:47110/mcp" }),
    ).toThrow(/127\.0\.0\.1 or localhost/);
  });
});
