import type { JsonFile } from "./json-file.js";
import type { UsageFetch } from "./sender.js";

export interface MemoryFile extends JsonFile {
  readonly writes: string[];
  readonly removeCount: number;
  readonly current: string | undefined;
}

/** An in-memory file that remembers every write, so tests can prove what was written. */
export function memoryFile(initial?: string): MemoryFile {
  let text: string | undefined = initial;
  const writes: string[] = [];
  let removeCount = 0;
  return {
    read: () => text,
    write: (value) => {
      text = value;
      writes.push(value);
    },
    remove: () => {
      text = undefined;
      removeCount += 1;
    },
    writes,
    get removeCount() {
      return removeCount;
    },
    get current() {
      return text;
    },
  };
}

export interface Post {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | undefined;
}

/** A fetch that records each request and answers with the status the respond function gives. */
export function recordingFetch(respond: (index: number) => number | Promise<number> = () => 200): {
  readonly fetch: UsageFetch;
  readonly posts: Post[];
} {
  const posts: Post[] = [];
  const fetch: UsageFetch = async (url, init) => {
    posts.push({ url, method: init.method, headers: init.headers, body: init.body });
    return { status: await respond(posts.length - 1) };
  };
  return { fetch, posts };
}

/** Lets pending promises (such as adb reads) finish. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** A 32-character run code made from a number. */
export function runCode(n: number): string {
  return n.toString(16).padStart(32, "0");
}

export const START_MS = Date.UTC(2026, 11, 23, 10, 0, 0);
