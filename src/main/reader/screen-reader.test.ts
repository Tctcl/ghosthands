import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { parseUiDump } from "../ui-tree.js";
import { parseReaderAnswer, ScreenReader, type ReaderProcess } from "./screen-reader.js";

const ANSWER = `GH screen 1080 2340 7
<hierarchy><node index="0" text="Wi&amp;Fi &#10;on" resource-id="android:id/title" class="android.widget.TextView" package="com.android.settings" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" visible-to-user="true" bounds="[0,10][200,60]"></node></hierarchy>
GH end
`;

class FakeProcess extends EventEmitter implements ReaderProcess {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly commands: string[] = [];
  killed = false;
  constructor(private readonly reply: (command: string, process: FakeProcess) => void) {
    super();
    this.stdin.setEncoding("utf8");
    this.stdin.on("data", (chunk: string) => {
      const command = chunk.trim();
      this.commands.push(command);
      this.reply(command, this);
    });
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
}

function setup(reply: (command: string, process: FakeProcess) => void, first = "GH ready\n") {
  const processes: FakeProcess[] = [];
  const adb: string[][] = [];
  let now = 0;
  const reader = new ScreenReader({
    runAdb: async (args) => {
      adb.push([...args]);
      return Buffer.from("");
    },
    spawnAdb: (args) => {
      adb.push([...args]);
      const process = new FakeProcess(reply);
      processes.push(process);
      process.stdout.write(first);
      return process;
    },
    dexPath: "reader.dex",
    exists: () => true,
    now: () => now,
    idleMs: 60_000,
  });
  return { reader, processes, adb, advance: (ms: number) => (now += ms) };
}

describe("parseReaderAnswer", () => {
  it("gives the size, the event count and elements parseUiDump understands", () => {
    const read = parseReaderAnswer(ANSWER);
    expect(read?.size).toEqual({ width: 1080, height: 2340 });
    expect(read?.events).toBe(7);
    expect(parseUiDump(read?.xml ?? "")).toMatchObject([
      { text: "Wi&Fi \non", clickable: true, bounds: { left: 0, top: 10, right: 200, bottom: 60 } },
    ]);
  });

  it("refuses an answer that was cut off", () => {
    expect(parseReaderAnswer("GH screen 1080 2340 7\n<hierarchy><node")).toBeUndefined();
  });
});

describe("ScreenReader", () => {
  it("starts one helper per phone and reuses it", async () => {
    const { reader, processes, adb } = setup((_command, process) => process.stdout.write(ANSWER));
    await Promise.all([reader.read("PIXEL"), reader.read("PIXEL")]);
    await reader.read("PIXEL", { after: 7, firstMs: 500, quietMs: 150, maxMs: 2000 });
    expect(processes).toHaveLength(1);
    expect(processes[0]?.commands).toEqual(["look 0", "look 0", "settle 7 500 150 2000 0"]);
    expect(adb[1]).toContain("app_process");
    reader.stopAll();
  });

  it("joins an answer that arrives in pieces", async () => {
    const { reader } = setup((_command, process) => {
      process.stdout.write(ANSWER.slice(0, 90));
      setImmediate(() => process.stdout.write(ANSWER.slice(90)));
    });
    expect((await reader.read("PIXEL"))?.events).toBe(7);
    reader.stopAll();
  });

  it("starts again once when the helper died, for example after the cable was pulled", async () => {
    let deaths = 0;
    const { reader, processes } = setup((_command, process) => {
      if (deaths++ === 0) process.emit("exit", 1);
      else process.stdout.write(ANSWER);
    });
    expect((await reader.read("PIXEL"))?.events).toBe(7);
    expect(processes).toHaveLength(2);
    reader.stopAll();
  });

  it("gives up on a phone where it can't start, and tries again a minute later", async () => {
    const { reader, processes, advance } = setup(() => undefined, "GH failed java.lang.SecurityException\n");
    expect(await reader.read("PIXEL")).toBeUndefined();
    expect(processes).toHaveLength(2);
    expect(await reader.read("PIXEL")).toBeUndefined();
    expect(processes).toHaveLength(2);
    advance(61_000);
    await reader.read("PIXEL");
    expect(processes).toHaveLength(4);
  });

  it("ends the helper when it is stopped", async () => {
    const { reader, processes } = setup((_command, process) => process.stdout.write(ANSWER));
    await reader.read("PIXEL");
    await reader.stop("PIXEL");
    expect(processes[0]?.killed).toBe(true);
  });
});
