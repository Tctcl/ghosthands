import { describe, expect, it } from "vitest";
import { ScreenLifecycle } from "./screenLifecycle";

function manualScheduler() {
  const tasks: Array<{ readonly callback: () => void; cancelled: boolean }> = [];
  const schedule = (callback: () => void): (() => void) => {
    const task = { callback, cancelled: false };
    tasks.push(task);
    return () => {
      task.cancelled = true;
    };
  };
  const flush = (): void => {
    for (const task of tasks.splice(0)) {
      if (!task.cancelled) task.callback();
    }
  };
  return { schedule, flush };
}

describe("screen lifecycle", () => {
  it("stops a screen only after a release has settled", () => {
    const scheduler = manualScheduler();
    const lifecycle = new ScreenLifecycle(scheduler.schedule);
    const stops: string[] = [];
    lifecycle.release("SERIAL1", "main", (serial, display) => stops.push(`${serial}:${display}`));
    expect(stops).toEqual([]);
    scheduler.flush();
    expect(stops).toEqual(["SERIAL1:main"]);
  });

  it("keeps a starting screen alive through StrictMode's mount-cleanup-mount cycle", () => {
    const scheduler = manualScheduler();
    const lifecycle = new ScreenLifecycle(scheduler.schedule);
    const stops: string[] = [];
    lifecycle.acquire("SERIAL1", "main");
    lifecycle.release("SERIAL1", "main", (serial, display) => stops.push(`${serial}:${display}`));
    lifecycle.acquire("SERIAL1", "main");
    scheduler.flush();
    expect(stops).toEqual([]);
  });

  it("still stops the old display when a panel changes source", () => {
    const scheduler = manualScheduler();
    const lifecycle = new ScreenLifecycle(scheduler.schedule);
    const stops: string[] = [];
    lifecycle.acquire("SERIAL1", "main");
    lifecycle.release("SERIAL1", "main", (serial, display) => stops.push(`${serial}:${display}`));
    lifecycle.acquire("SERIAL1", "display-1");
    scheduler.flush();
    expect(stops).toEqual(["SERIAL1:main"]);
  });

  it("stops a screen after a later unmount", () => {
    const scheduler = manualScheduler();
    const lifecycle = new ScreenLifecycle(scheduler.schedule);
    const stops: string[] = [];
    lifecycle.acquire("SERIAL1", "main");
    lifecycle.release("SERIAL1", "main", (serial, display) => stops.push(`${serial}:${display}`));
    scheduler.flush();
    expect(stops).toEqual(["SERIAL1:main"]);
  });
});
