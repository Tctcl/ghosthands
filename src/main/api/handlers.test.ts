import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AgentError } from "../agents/hub.js";
import { API_ROUTES, apiErrorResponse, callerName, RequestError } from "./handlers.js";

describe("callerName", () => {
  it("uses the nickname slug rules and defaults to script", () => {
    expect(callerName(undefined)).toBe("script");
    expect(callerName("")).toBe("script");
    expect(callerName("   ")).toBe("script");
    expect(callerName("Nightly Job")).toBe("nightly-job");
    expect(callerName(["Cron", "Ignored"])).toBe("cron");
    expect(callerName("agent")).toBe("agent");
    expect(callerName("!!!")).toBe("script");
  });
});

describe("apiErrorResponse", () => {
  it("maps paused, denied and pending hub errors to 409", () => {
    for (const message of [
      "The user paused all agents in Ghosthands. Wait until they resume.",
      "The user did not allow script to control Pixel 8.",
      "The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then call tap again.",
    ]) {
      const response = apiErrorResponse(new AgentError(message));
      expect(response.status).toBe(409);
      expect(JSON.parse(String(response.body))).toEqual({ error: message });
    }
  });

  it("maps other errors to 500 and request errors to their status", () => {
    expect(apiErrorResponse(new AgentError("No ready Android device is connected.")).status).toBe(500);
    const bad = apiErrorResponse(new RequestError(400, "Invalid body", { Allow: "GET" }));
    expect(bad.status).toBe(400);
    expect(bad.headers).toMatchObject({ Allow: "GET" });
    expect(apiErrorResponse("boom").status).toBe(500);
  });
});

function openApiOperations(yaml: string): Set<string> {
  const operations = new Set<string>();
  let path: string | undefined;
  for (const line of yaml.split(/\r?\n/)) {
    const pathMatch = /^  (\/[^:]+):\s*$/.exec(line);
    if (pathMatch !== null) {
      path = pathMatch[1];
      continue;
    }
    if (/^\S/.test(line)) {
      path = undefined;
      continue;
    }
    if (path === undefined) continue;
    const methodMatch = /^    (get|post|put|patch|delete|head|options):\s*$/.exec(line);
    if (methodMatch !== null) operations.add(`${(methodMatch[1] ?? "").toUpperCase()} ${path}`);
  }
  return operations;
}

describe("OpenAPI document", () => {
  const yaml = readFileSync(new URL("../../../docs/api/openapi.yaml", import.meta.url), "utf8");

  it("describes every implemented route and nothing else", () => {
    const documented = openApiOperations(yaml);
    const implemented = new Set(API_ROUTES.map((route) => `${route.method} ${route.path}`));
    for (const route of implemented) expect(documented.has(route), `${route} is in openapi.yaml`).toBe(true);
    expect(documented).toEqual(implemented);
  });

  it("documents bearer auth, the caller header and all response error codes", () => {
    expect(yaml).toContain("openapi: 3.1.0");
    expect(yaml).toContain("bearerAuth:");
    expect(yaml).toContain("scheme: bearer");
    expect(yaml).toContain("name: X-Ghosthands-Agent");
    expect(yaml).toContain("in: header");
    for (const status of ["'400'", "'401'", "'403'", "'409'", "'500'"]) {
      expect(yaml).toContain(status);
    }
  });
});
