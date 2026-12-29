import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkRecording } from "../../shared/flows/recording.js";

const examplesFolder = fileURLToPath(new URL("../../../resources/flow-examples/", import.meta.url));

describe("example flow runs", () => {
  it("has four converted runs and every one passes checkRecording", () => {
    const names = readdirSync(examplesFolder).filter((name) => existsSync(join(examplesFolder, name, "run.json")));
    expect(names).toHaveLength(4);
    for (const name of names) {
      const parsed: unknown = JSON.parse(readFileSync(join(examplesFolder, name, "run.json"), "utf8"));
      const checked = checkRecording(parsed);
      expect(checked.ok ? [] : checked.problems).toEqual([]);
      const recording = checked.ok ? checked.recording : undefined;
      expect(recording?.id).toBe(name);
      const pictures =
        recording?.events.flatMap((event) =>
          event.piece === "read_screen" && event.data.picture !== undefined ? [event.data.picture] : [],
        ) ?? [];
      for (const picture of pictures) {
        expect(existsSync(join(examplesFolder, name, picture))).toBe(true);
      }
    }
  });
});
