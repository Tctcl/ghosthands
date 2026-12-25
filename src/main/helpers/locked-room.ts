import { app, session, WebContentsView, type Session } from "electron";

/** Runs one function of a helper and gives back the text it answered with. */
export interface HelperRoom {
  run(code: string, call: "read" | "act", input: string): Promise<string>;
  /** What the room's process uses, in MB, while it is open. */
  memoryMb?(): number | undefined;
  close(): void;
}

const LIMIT_MS = 1000;
/** Added for starting the room and handing texts over, before the whole process is ended. */
const SPARE_MS = 3000;
const MAX_ANSWER = 200_000;
/** A helper needs a few megabytes. Checked while a call takes longer than usual. */
const MOST_MEMORY_KB = 700 * 1024;
const WATCH_MS = 60;
/** An empty room closes, so nothing stays behind that nobody uses. */
const EMPTY_MS = 60_000;

/** No network, no files, no frames, no code from texts. Workers may only start from the room itself. */
const PAGE = `data:text/html,${encodeURIComponent(
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">`,
)}`;

/** Runs in the worker before the helper's code and hands it plain data only. */
const BEFORE = `"use strict";
const __post = self.postMessage.bind(self);
const __pixels = (text) => Uint8ClampedArray.from(atob(text), (letter) => letter.charCodeAt(0));
self.onmessage = ({ data }) => {
  let answer;
  try {
    const input = JSON.parse(data.input);
    for (const picture of input.pictures) picture.data = __pixels(picture.data);
    const result = data.call === "read" ? read(input) : act(input, input.action);
    answer = JSON.stringify({ result: result ?? null });
  } catch (error) {
    answer = JSON.stringify({ error: String(error && error.message || error).slice(0, 300) });
  }
  __post(answer);
};
`;

/** Runs in the room's page: one new worker per call, ended after its first answer or when time is up. */
const CALL = `(({ before, code, call, input, limit, most }) => new Promise((done) => {
  const url = URL.createObjectURL(new Blob([before, code], { type: "text/javascript" }));
  const worker = new Worker(url);
  const finish = (answer) => {
    clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
    done(answer);
  };
  const problem = (error) => finish(JSON.stringify({ error }));
  const timer = setTimeout(() => problem("It took longer than " + limit + " ms and was stopped."), limit);
  worker.onmessage = ({ data }) => (typeof data === "string" && data.length <= most ? finish(data) : problem("Its answer is too large."));
  worker.onerror = (event) => {
    event.preventDefault();
    problem(String(event.message || "It could not start.").slice(0, 300) + (event.lineno > ${BEFORE.split("\n").length - 1} ? " (line " + (event.lineno - ${BEFORE.split("\n").length - 1}) + ")" : ""));
  };
  worker.postMessage({ call, input });
}))`;

/**
 * The locked-down place for helpers that agents wrote: a separate process in Chromium's sandbox, without
 * Node, without a network and without a page of its own. One call runs at a time, each in a new worker,
 * so a helper keeps nothing and never meets another one.
 */
export class LockedRoom implements HelperRoom {
  private view: WebContentsView | undefined;
  private opening: Promise<WebContentsView> | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private empty: ReturnType<typeof setTimeout> | undefined;
  private guarded: Session | undefined;

  run(code: string, call: "read" | "act", input: string): Promise<string> {
    const answer = this.queue.then(() => this.runNow(code, call, input));
    this.queue = answer.catch(() => undefined);
    return answer;
  }

  memoryMb(): number | undefined {
    if (this.view === undefined || this.view.webContents.isDestroyed()) return undefined;
    const pid = this.view.webContents.getOSProcessId();
    const used = app.getAppMetrics().find((entry) => entry.pid === pid)?.memory.workingSetSize;
    return used === undefined ? undefined : Math.round(used / 1024);
  }

  close(): void {
    clearTimeout(this.empty);
    const view = this.view;
    this.view = undefined;
    this.opening = undefined;
    if (view === undefined || view.webContents.isDestroyed()) return;
    // A helper that keeps the process busy can't hold this up.
    view.webContents.forcefullyCrashRenderer();
    view.webContents.close();
  }

  private async runNow(code: string, call: "read" | "act", input: string): Promise<string> {
    clearTimeout(this.empty);
    const view = await (this.opening ??= this.open());
    const job = JSON.stringify({ before: BEFORE, code: `${code}\n`, call, input, limit: LIMIT_MS, most: MAX_ANSWER });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watch: ReturnType<typeof setInterval> | undefined;
    let gone = (): void => undefined;
    const pid = view.webContents.getOSProcessId();
    const tooLarge = (): boolean => app.getAppMetrics().some((entry) => entry.pid === pid && entry.memory.workingSetSize > MOST_MEMORY_KB);
    try {
      const answer: unknown = await Promise.race([
        view.webContents.executeJavaScript(`${CALL}(${job.replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")})`),
        new Promise((_, reject) => {
          gone = () => reject(new Error("The helper used too much memory and was stopped."));
          view.webContents.once("render-process-gone", gone);
          watch = setInterval(() => {
            if (tooLarge()) gone();
          }, WATCH_MS);
          timer = setTimeout(() => reject(new Error("The helper didn't stop in time and was ended.")), LIMIT_MS + SPARE_MS);
        }),
      ]);
      if (typeof answer !== "string" || answer.length > MAX_ANSWER) throw new Error("The helper's answer is too large.");
      return answer;
    } catch (error) {
      this.close();
      throw error;
    } finally {
      clearTimeout(timer);
      clearInterval(watch);
      if (!view.webContents?.isDestroyed()) view.webContents?.off("render-process-gone", gone);
      this.empty = setTimeout(() => this.close(), EMPTY_MS);
      this.empty.unref();
    }
  }

  private async open(): Promise<WebContentsView> {
    const view = new WebContentsView({
      webPreferences: {
        session: (this.guarded ??= guard(session.fromPartition("helpers", { cache: false }))),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webgl: false,
        devTools: false,
        disableDialogs: true,
        backgroundThrottling: false,
      },
    });
    this.view = view;
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
    try {
      await contents.loadURL(PAGE);
    } catch (error) {
      this.close();
      throw error;
    }
    return view;
  }
}

/** Refuses everything that would leave the room, even if a helper got past the page's own rules. */
function guard(room: Session): Session {
  room.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !(url === PAGE || url.startsWith("blob:")) }));
  room.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  room.setPermissionCheckHandler(() => false);
  room.setDevicePermissionHandler(() => false);
  room.on("will-download", (event) => event.preventDefault());
  return room;
}
