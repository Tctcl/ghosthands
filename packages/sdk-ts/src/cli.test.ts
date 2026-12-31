import { describe, expect, it } from "vitest";
import { runRunner } from "./cli.js";
import { Ghosthands, type FetchLike } from "./index.js";

interface RecordedCall {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

function runnerHarness(
  files: Readonly<Record<string, string>>,
  respond: (call: RecordedCall) => unknown,
): {
  readonly run: (argv: readonly string[]) => Promise<number>;
  readonly calls: RecordedCall[];
  readonly stdout: string[];
  readonly stderr: string[];
  readonly written: { readonly path: string; readonly content: string }[];
} {
  const calls: RecordedCall[] = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const written: { readonly path: string; readonly content: string }[] = [];
  const fetch: FetchLike = async (input, init) => {
    const call: RecordedCall = {
      url: input,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);
    return new Response(JSON.stringify(respond(call)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const run = (argv: readonly string[]): Promise<number> =>
    runRunner(argv, {
      createClient: (options) =>
        new Ghosthands({
          token: "gh_test",
          agent: options.agent ?? "ghosthands-run",
          baseUrl: options.baseUrl ?? "http://127.0.0.1:47110",
          fetch,
        }),
      io: {
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line),
        readText: (path) => {
          const text = files[path];
          if (text === undefined) throw new Error(`Missing test file ${path}`);
          return text;
        },
        writeText: (path, content) => written.push({ path, content }),
        importFile: async () => {
          throw new Error("Unexpected import");
        },
      },
    });
  return { run, calls, stdout, stderr, written };
}

const IMPORTED_MACRO = {
  schemaVersion: 2,
  id: "imported-9",
  name: "Shop",
  about: "Weekly shop",
  createdBy: "file",
  changedBy: ["claude"],
  devices: [{ id: "shop", kind: "browser", scope: "web:example.com" }],
  steps: [{ kind: "fill", target: { role: "textbox", name: "Code" }, text: "{{code}}" }],
};

describe("ghosthands-run macro options", () => {
  it("describes --device and --param in help", async () => {
    const harness = runnerHarness({}, () => ({}));

    const code = await harness.run(["--help"]);

    expect(code).toBe(0);
    const help = harness.stdout.join("\n");
    expect(help).toContain("--device <slot>=<device>");
    expect(help).toContain("--param <name>=<value>");
    expect(help).toContain("saved:");
    expect(harness.calls).toEqual([]);
  });

  it("imports a JSON macro whole, uses new for one browser slot and fills blanks", async () => {
    const source = { ...IMPORTED_MACRO, id: "web-one" };
    const harness = runnerHarness({ "shop.json": JSON.stringify(source) }, (call) => {
      if (call.url.endsWith("/import-macro")) return { macro: IMPORTED_MACRO };
      if (call.url.endsWith("/run-macro")) {
        return { macroId: "imported-9", macroName: "Shop", completed: true, stepsRun: 1, totalSteps: 1 };
      }
      throw new Error(`Unexpected call ${call.url}`);
    });

    const code = await harness.run(["shop.json", "--param", "code=a=b"]);

    expect(code).toBe(0);
    expect(harness.calls.map((call) => new URL(call.url).pathname)).toEqual([
      "/api/v1/import-macro",
      "/api/v1/run-macro",
    ]);
    expect(harness.calls[0]?.body).toEqual(source);
    expect(harness.calls[1]?.body).toEqual({
      name: "imported-9",
      devices: [{ slot: "shop", device: "new" }],
      params: { code: "a=b" },
    });
  });

  it("uses repeated --device choices for their slots", async () => {
    const macro = {
      schemaVersion: 2,
      id: "both",
      name: "Both",
      createdBy: "user",
      devices: [
        { id: "phone", kind: "phone" },
        { id: "browser", kind: "browser" },
      ],
      steps: [{ kind: "tap", target: { role: "button", name: "Go" } }],
    };
    const harness = runnerHarness({ "both.json": JSON.stringify(macro) }, (call) => {
      if (call.url.endsWith("/import-macro")) return { macro };
      if (call.url.endsWith("/run-macro")) {
        return { macroId: "both", macroName: "Both", completed: true, stepsRun: 1, totalSteps: 1 };
      }
      throw new Error(`Unexpected call ${call.url}`);
    });

    const code = await harness.run([
      "both.json",
      "--device",
      "phone=SERIAL1",
      "--device",
      "browser=saved:work",
    ]);

    expect(code).toBe(0);
    expect(harness.calls[1]?.body).toEqual({
      name: "both",
      devices: [
        { slot: "phone", device: "SERIAL1" },
        { slot: "browser", device: "saved:work" },
      ],
    });
  });

  it("names the slot when a macro has no choice for it", async () => {
    const macro = {
      schemaVersion: 2,
      id: "mixed",
      name: "Mixed",
      createdBy: "user",
      devices: [
        { id: "notes", kind: "desktop" },
        { id: "shop", kind: "browser" },
      ],
      steps: [{ kind: "tap", target: { role: "button", name: "Go" } }],
    };
    const harness = runnerHarness({ "mixed.json": JSON.stringify(macro) }, (call) => {
      if (call.url.endsWith("/import-macro")) return { macro };
      throw new Error(`Unexpected call ${call.url}`);
    });

    const code = await harness.run(["mixed.json"]);

    expect(code).toBe(1);
    expect(harness.calls.map((call) => new URL(call.url).pathname)).toEqual(["/api/v1/import-macro"]);
    const output = [...harness.stdout, ...harness.stderr].join("\n");
    expect(output).toContain("notes");
    expect(output).toContain("--device notes=<device>");
  });

  it("keeps --serial working for a saved single phone macro", async () => {
    const macro = {
      schemaVersion: 2,
      id: "phone-one",
      name: "Morning",
      createdBy: "user",
      devices: [{ id: "phone", kind: "phone" }],
      steps: [{ kind: "wait", ms: 1 }],
    };
    const harness = runnerHarness({}, (call) => {
      if (call.url.endsWith("/macros")) return { macros: [macro] };
      if (call.url.endsWith("/run-macro")) {
        return { macroId: "phone-one", macroName: "Morning", completed: true, stepsRun: 1, totalSteps: 1 };
      }
      throw new Error(`Unexpected call ${call.url}`);
    });

    const code = await harness.run(["--macro", "Morning", "--serial", "SERIAL1"]);

    expect(code).toBe(0);
    expect(harness.calls.map((call) => new URL(call.url).pathname)).toEqual([
      "/api/v1/macros",
      "/api/v1/run-macro",
    ]);
    expect(harness.calls[1]?.body).toEqual({ name: "Morning", serial: "SERIAL1" });
  });

  it("gives each of several macros only its own choices, and refuses an unknown slot for one alone", async () => {
    const macro = (id: string, kind: string): unknown => ({
      schemaVersion: 2,
      id,
      name: id,
      createdBy: "user",
      devices: [{ id: kind, kind }],
      steps: [{ kind: "tap", target: { role: "button", name: "Go" } }],
    });
    const respond = (call: RecordedCall): unknown =>
      call.url.endsWith("/macros")
        ? { macros: [macro("app", "phone"), macro("site", "browser")] }
        : { macroId: "x", macroName: "x", completed: true, stepsRun: 1, totalSteps: 1 };
    const choices = ["--device", "phone=SERIAL1", "--device", "browser=saved:work"];

    const both = runnerHarness({}, respond);
    expect(await both.run(["--macro", "app", "--macro", "site", ...choices])).toBe(0);
    expect(both.calls.filter((call) => call.url.endsWith("/run-macro")).map((call) => call.body)).toEqual([
      { name: "app", devices: [{ slot: "phone", device: "SERIAL1" }] },
      { name: "site", devices: [{ slot: "browser", device: "saved:work" }] },
    ]);

    const alone = runnerHarness({}, respond);
    expect(await alone.run(["--macro", "site", ...choices])).toBe(1);
    expect(alone.stdout.join("\n")).toContain('no device slot "phone"');
  });

  it("uses new for a saved macro with one browser slot", async () => {
    const macro = {
      schemaVersion: 2,
      id: "web-one",
      name: "Shop",
      createdBy: "user",
      devices: [{ id: "shop", kind: "browser" }],
      steps: [{ kind: "tap", target: { role: "button", name: "Buy" } }],
    };
    const harness = runnerHarness({}, (call) => {
      if (call.url.endsWith("/macros")) return { macros: [macro] };
      if (call.url.endsWith("/run-macro")) {
        return { macroId: "web-one", macroName: "Shop", completed: true, stepsRun: 1, totalSteps: 1 };
      }
      throw new Error(`Unexpected call ${call.url}`);
    });

    const code = await harness.run(["--macro", "Shop"]);

    expect(code).toBe(0);
    expect(harness.calls[1]?.body).toEqual({
      name: "Shop",
      devices: [{ slot: "shop", device: "new" }],
    });
  });
});
