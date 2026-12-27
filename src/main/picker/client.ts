import { parseChoice } from "./prompt.js";

export const PICKER_TIMEOUT_MS = 8000;
export const PICKER_MAX_TOKENS = 32;
export const PICKER_MAX_RESPONSE_BYTES = 256 * 1024;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const RETRYABLE_STATUS = new Set([400, 415, 422]);
const SYSTEM_PROMPT = "You pick the next step on a phone screen. Answer with one JSON object and nothing else.";

export interface PickerFetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal: AbortSignal;
  readonly redirect: "error";
}

/** The part of fetch this module needs, so tests can pass a fake. */
export type PickerFetch = (url: string, init: PickerFetchInit) => Promise<Response>;

export interface PickerClientOptions {
  readonly address: string;
  readonly model: string;
  readonly fetch?: PickerFetch;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
}

export interface PickerClient {
  readonly endpoint: string;
  /** Asks the model and returns the text in its reply. */
  ask(prompt: string): Promise<string>;
  /** Asks the model and reads one choice number. Invalid answers give undefined. */
  choose(prompt: string, choiceCount: number): Promise<number | undefined>;
}

export class PickerModelError extends Error {
  override name = "PickerModelError";
}

/**
 * Checks a server's address. Only plain http on this computer is allowed:
 * 127.0.0.1, ::1 or localhost. Anything else is refused.
 */
export function localServerUrl(address: string): URL {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    throw new PickerModelError(
      "The model server address is not a valid URL. Use an http address on this computer, such as http://127.0.0.1:11434.",
    );
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "http:" ||
    !LOCAL_HOSTS.has(host) ||
    url.username !== "" ||
    url.password !== "" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new PickerModelError(
      "The model server must be at an http address on this computer: 127.0.0.1, ::1 or localhost. Change the address to one of these, such as http://127.0.0.1:11434.",
    );
  }
  return url;
}

/** The chat completions address of a server on this computer. */
export function chatCompletionsUrl(address: string): string {
  const url = localServerUrl(address);
  let path = url.pathname.replace(/\/+$/u, "");
  if (!path.endsWith("/chat/completions")) {
    path = path.endsWith("/v1") ? `${path}/chat/completions` : `${path}/v1/chat/completions`;
  }
  return `http://${url.host}${path}`;
}

function requestBody(model: string, prompt: string, useSchema: boolean, thinkingOff: boolean): string {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    temperature: 0,
    max_tokens: PICKER_MAX_TOKENS,
    stream: false,
  };
  if (useSchema) {
    body["response_format"] = {
      type: "json_schema",
      json_schema: {
        name: "picker_choice",
        strict: true,
        schema: {
          type: "object",
          properties: { choice: { type: "integer" } },
          required: ["choice"],
          additionalProperties: false,
        },
      },
    };
  }
  if (thinkingOff) {
    body["think"] = false;
    body["reasoning_effort"] = "none";
    body["chat_template_kwargs"] = { enable_thinking: false };
  }
  return JSON.stringify(body);
}

function bytesLabel(bytes: number): string {
  const kb = bytes / 1024;
  return kb >= 1 ? `${Number(kb.toFixed(1))} KB` : `${bytes} bytes`;
}

export async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const header = response.headers.get("content-length");
  if (header !== null) {
    const declared = Number(header);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new PickerModelError(
        `The model server answered with more than ${bytesLabel(maxBytes)}. Check that the address is an OpenAI-compatible chat completions server.`,
      );
    }
  }
  const body = response.body;
  if (body === null) {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.byteLength > maxBytes) {
      throw new PickerModelError(
        `The model server answered with more than ${bytesLabel(maxBytes)}. Check that the address is an OpenAI-compatible chat completions server.`,
      );
    }
    return data.toString("utf8");
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new PickerModelError(
        `The model server answered with more than ${bytesLabel(maxBytes)}. Check that the address is an OpenAI-compatible chat completions server.`,
      );
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

async function withSignal<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new PickerModelError("Aborted");
  let listener: (() => void) | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        listener = () => reject(new PickerModelError("Aborted"));
        signal.addEventListener("abort", listener, { once: true });
      }),
    ]);
  } finally {
    if (listener !== undefined) signal.removeEventListener("abort", listener);
  }
}

function timeoutError(timeoutMs: number): PickerModelError {
  const limit = timeoutMs >= 1000 ? `${Number((timeoutMs / 1000).toFixed(1))} seconds` : `${timeoutMs} ms`;
  return new PickerModelError(
    `The model server did not answer within ${limit}. Check that it is running and not busy, or use a faster model.`,
  );
}

function cleanDetail(text: string): string {
  return text
    .replaceAll(/\p{Cc}/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim()
    .slice(0, 160);
}

function statusError(status: number, detail: string, endpoint: string): PickerModelError {
  if (status === 404) {
    return new PickerModelError(
      `The model server has no chat completions endpoint at ${endpoint}. Check the address and that the server is OpenAI-compatible.`,
    );
  }
  if (status === 401 || status === 403) {
    return new PickerModelError(
      "The model server asked for a key. This picker sends no key; turn off authentication on the local server or use another server.",
    );
  }
  if (status === 429) {
    return new PickerModelError("The model server is busy. Wait a moment or use another model server.");
  }
  const said = cleanDetail(detail);
  const extra = said === "" ? "" : ` Server said: ${said}`;
  return new PickerModelError(
    `The model server refused the request (status ${status}). Check that the model name is right and that the server supports chat completions.${extra}`,
  );
}

function chatContent(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PickerModelError(
      "The model server did not answer with JSON. Check that the address points to an OpenAI-compatible chat completions server.",
    );
  }
  if (typeof parsed !== "object" || parsed === null || !("choices" in parsed)) {
    throw new PickerModelError(
      "The model server's answer has no choices. Check that the address points to an OpenAI-compatible chat completions server.",
    );
  }
  const choices = parsed.choices;
  const first: unknown = Array.isArray(choices) ? choices[0] : undefined;
  if (typeof first !== "object" || first === null || !("message" in first)) {
    throw new PickerModelError("The model returned no message. Check that the model is loaded and ready on the server.");
  }
  const message = first.message;
  if (typeof message !== "object" || message === null || !("content" in message)) {
    throw new PickerModelError("The model returned no text. Check that the model is loaded and ready on the server.");
  }
  const content = message.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string") parts.push(part.text);
    }
    return parts.join("").trim();
  }
  throw new PickerModelError("The model returned no text. Check that the model is loaded and ready on the server.");
}

/** Makes a client for one OpenAI-compatible server on this computer. No key, no environment reads. */
export function createPickerClient(options: PickerClientOptions): PickerClient {
  const endpoint = chatCompletionsUrl(options.address);
  const model = options.model.trim();
  if (model === "") {
    throw new PickerModelError("Set a model name. List the server's models or check its settings, then pass a model name.");
  }
  const timeoutMs = options.timeoutMs ?? PICKER_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? PICKER_MAX_RESPONSE_BYTES;
  const fetchImpl: PickerFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const origin = new URL(endpoint).origin;

  const ask = async (prompt: string): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let useSchema = true;
      let thinkingOff = true;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const body = requestBody(model, prompt, useSchema, thinkingOff);
        let response: Response;
        try {
          response = await withSignal(
            fetchImpl(endpoint, {
              method: "POST",
              headers: { "content-type": "application/json", accept: "application/json" },
              body,
              signal: controller.signal,
              redirect: "error",
            }),
            controller.signal,
          );
        } catch (error) {
          if (error instanceof PickerModelError && error.message !== "Aborted") throw error;
          if (controller.signal.aborted) throw timeoutError(timeoutMs);
          throw new PickerModelError(
            `Could not reach the model server at ${origin}. Check that the server is running and that the address is right.`,
            { cause: error },
          );
        }
        if (response.redirected || (response.status >= 300 && response.status < 400)) {
          throw new PickerModelError(
            "The model server tried to redirect. Use the server's address directly and check that it is OpenAI-compatible.",
          );
        }
        if (response.ok) {
          try {
            const text = await withSignal(readLimited(response, maxBytes), controller.signal);
            return chatContent(text);
          } catch (error) {
            if (error instanceof PickerModelError && error.message !== "Aborted") throw error;
            if (controller.signal.aborted) throw timeoutError(timeoutMs);
            if (error instanceof PickerModelError) throw error;
            throw new PickerModelError(
              "Could not read the model server's answer. Check that it is an OpenAI-compatible chat completions server.",
              { cause: error },
            );
          }
        }
        const retryable = RETRYABLE_STATUS.has(response.status);
        let detail = "";
        if (retryable) {
          try {
            detail = await withSignal(readLimited(response, maxBytes), controller.signal);
          } catch (error) {
            if (error instanceof PickerModelError && error.message !== "Aborted") throw error;
            if (controller.signal.aborted) throw timeoutError(timeoutMs);
          }
        }
        if (!retryable || attempt === 2) throw statusError(response.status, detail, endpoint);
        const lower = detail.toLowerCase();
        const mentionsThinking = /reasoning|think|chat[_ -]?template|unknown|unrecognized|unexpected|extra/.test(lower);
        const mentionsSchema = /response[_ -]?format|json[_ -]?schema|structured/.test(lower);
        let changed = false;
        if (thinkingOff && mentionsThinking) {
          thinkingOff = false;
          changed = true;
        }
        if (useSchema && mentionsSchema) {
          useSchema = false;
          changed = true;
        }
        if (!changed) {
          if (useSchema) useSchema = false;
          else if (thinkingOff) thinkingOff = false;
          else throw statusError(response.status, detail, endpoint);
        }
      }
      throw new PickerModelError("The model server did not accept the request. Check the address and model name.");
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    endpoint,
    ask,
    choose: async (prompt: string, choiceCount: number): Promise<number | undefined> =>
      parseChoice(await ask(prompt), choiceCount),
  };
}

/** Asks the model at this address for one choice. Invalid answers give undefined. */
export async function chooseWithModel(
  options: PickerClientOptions,
  prompt: string,
  choiceCount: number,
): Promise<number | undefined> {
  return createPickerClient(options).choose(prompt, choiceCount);
}
