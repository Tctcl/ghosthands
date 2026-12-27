import { describe, expect, it } from "vitest";
import {
  chatCompletionsUrl,
  createPickerClient,
  PickerModelError,
  PICKER_MAX_TOKENS,
  type PickerFetch,
  type PickerFetchInit,
} from "./client.js";

const ADDRESS = "http://127.0.0.1:11434";

function message(content: unknown, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(handler: (url: string, init: PickerFetchInit, call: number) => Response | Promise<Response>) {
  const calls: Array<{ readonly url: string; readonly init: PickerFetchInit }> = [];
  const fetch: PickerFetch = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init, calls.length);
  };
  return { fetch, calls };
}

function jsonBody(init: PickerFetchInit | undefined): Record<string, unknown> {
  return JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
}

describe("chatCompletionsUrl", () => {
  it("builds the chat completions address on this computer", () => {
    expect(chatCompletionsUrl("http://127.0.0.1:11434")).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(chatCompletionsUrl("http://localhost:1234/v1")).toBe("http://localhost:1234/v1/chat/completions");
    expect(chatCompletionsUrl("http://[::1]:8080/v1/")).toBe("http://[::1]:8080/v1/chat/completions");
    expect(chatCompletionsUrl("http://127.0.0.1:8080/v1/chat/completions")).toBe(
      "http://127.0.0.1:8080/v1/chat/completions",
    );
  });

  it("refuses anything that is not local plain http", () => {
    for (const address of [
      "",
      "not a url",
      "https://127.0.0.1:11434",
      "http://example.com:11434",
      "http://192.168.1.5:11434",
      "http://0.0.0.0:11434",
      "http://127.0.0.1.example.org:11434",
      "http://user@127.0.0.1:11434",
      "http://127.0.0.1:11434/?x=1",
      "http://127.0.0.1:11434/#x",
    ]) {
      expect(() => chatCompletionsUrl(address)).toThrow(PickerModelError);
      expect(() => chatCompletionsUrl(address)).toThrow(/http address|check/i);
    }
  });
});

describe("createPickerClient", () => {
  it("asks for one choice with low temperature, few tokens and a schema", async () => {
    const fake = fakeFetch(() => message('{"choice": 2}'));
    const client = createPickerClient({ address: ADDRESS, model: "test-model", fetch: fake.fetch });
    const answer = await client.choose("Pick one.", 3);
    expect(answer).toBe(2);
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0];
    expect(call?.url).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(call?.init.method).toBe("POST");
    expect(call?.init.redirect).toBe("error");
    expect(call?.init.headers["content-type"]).toBe("application/json");
    expect(Object.keys(call?.init.headers ?? {}).some((name) => name.toLowerCase() === "authorization")).toBe(false);
    const body = jsonBody(call?.init);
    expect(body["model"]).toBe("test-model");
    expect(body["temperature"]).toBe(0);
    expect(body["max_tokens"]).toBe(PICKER_MAX_TOKENS);
    expect(body["stream"]).toBe(false);
    expect(body["think"]).toBe(false);
    expect(body["reasoning_effort"]).toBe("none");
    expect(body["chat_template_kwargs"]).toEqual({ enable_thinking: false });
    const format = body["response_format"] as {
      type?: string;
      json_schema?: { schema?: { properties?: { choice?: { type?: string } }; required?: string[] } };
    };
    expect(format.type).toBe("json_schema");
    expect(format.json_schema?.schema?.properties?.choice?.type).toBe("integer");
    expect(format.json_schema?.schema?.required).toEqual(["choice"]);
    const messages = body["messages"] as Array<{ role?: string; content?: string }> | undefined;
    expect(messages?.some((item) => item.role === "user" && item.content === "Pick one.")).toBe(true);
  });

  it("returns the raw text from ask and undefined for an invalid choice", async () => {
    const fake = fakeFetch(() => message("not a number"));
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
    expect(await client.ask("Hello")).toBe("not a number");
    expect(await client.choose("Hello", 4)).toBeUndefined();
  });

  it("falls back without the schema when a server refuses response_format", async () => {
    const fake = fakeFetch((_url, _init, call) => {
      if (call === 1) return new Response('{"error":"response_format json_schema is not supported"}', { status: 400 });
      return message('{"choice": 1}');
    });
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
    expect(await client.choose("Pick.", 3)).toBe(1);
    expect(fake.calls).toHaveLength(2);
    const first = jsonBody(fake.calls[0]?.init);
    const second = jsonBody(fake.calls[1]?.init);
    expect(first["response_format"]).toBeDefined();
    expect(second["response_format"]).toBeUndefined();
    expect(second["think"]).toBe(false);
  });

  it("drops thinking fields when a server refuses them and keeps the schema", async () => {
    const fake = fakeFetch((_url, _init, call) => {
      if (call === 1) return new Response('{"error":"unknown field reasoning_effort"}', { status: 400 });
      return message('{"choice": 2}');
    });
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
    expect(await client.choose("Pick.", 3)).toBe(2);
    expect(fake.calls).toHaveLength(2);
    const second = jsonBody(fake.calls[1]?.init);
    expect(second["response_format"]).toBeDefined();
    expect(second["think"]).toBeUndefined();
    expect(second["reasoning_effort"]).toBeUndefined();
    expect(second["chat_template_kwargs"]).toBeUndefined();
  });

  it("falls back to plain output on a generic refusal, then gives up", async () => {
    const fake = fakeFetch((_url, _init, call) => {
      if (call < 3) return new Response("bad request", { status: 400 });
      return message("2");
    });
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
    expect(await client.choose("Pick.", 3)).toBe(2);
    expect(fake.calls).toHaveLength(3);
    const plain = jsonBody(fake.calls[2]?.init);
    expect(plain["response_format"]).toBeUndefined();
    expect(plain["think"]).toBeUndefined();
  });

  it("stops after a timeout with a clear next step", async () => {
    const fake = fakeFetch(() => new Promise<Response>(() => undefined));
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch, timeoutMs: 20 });
    await expect(client.ask("pick")).rejects.toThrow(/did not answer within 20 ms.*Check that it is running/);
  });

  it("refuses a redirect answer", async () => {
    const fake = fakeFetch(() => new Response(null, { status: 302, headers: { location: "http://example.com" } }));
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
    await expect(client.ask("pick")).rejects.toThrow(/redirect/);
  });

  it("limits the response size", async () => {
    const fake = fakeFetch(() => new Response("x".repeat(200), { status: 200 }));
    const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch, maxBytes: 40 });
    await expect(client.ask("pick")).rejects.toThrow(/more than 40 bytes.*Check/);
  });

  it("explains network and server errors with what to do", async () => {
    const offline = fakeFetch(() => {
      throw new Error("connect ECONNREFUSED");
    });
    const offlineClient = createPickerClient({ address: ADDRESS, model: "m", fetch: offline.fetch });
    await expect(offlineClient.ask("pick")).rejects.toThrow(/Could not reach the model server.*Check that the server is running/);

    for (const [status, pattern] of [
      [404, /no chat completions endpoint.*Check the address/],
      [401, /asked for a key.*turn off authentication/],
      [429, /busy.*Wait/],
      [500, /status 500.*Check that the model name/],
    ] as const) {
      const fake = fakeFetch(() => new Response("server error", { status }));
      const client = createPickerClient({ address: ADDRESS, model: "m", fetch: fake.fetch });
      await expect(client.ask("pick")).rejects.toThrow(pattern);
    }
  });

  it("refuses a bad answer shape or bad JSON", async () => {
    const badJson = fakeFetch(() => new Response("<html>not json</html>", { status: 200 }));
    await expect(createPickerClient({ address: ADDRESS, model: "m", fetch: badJson.fetch }).ask("pick")).rejects.toThrow(
      /did not answer with JSON.*Check/,
    );
    const empty = fakeFetch(() => new Response('{"choices":[]}', { status: 200 }));
    await expect(createPickerClient({ address: ADDRESS, model: "m", fetch: empty.fetch }).ask("pick")).rejects.toThrow(
      /returned no message.*Check/,
    );
  });

  it("requires a model name", () => {
    expect(() => createPickerClient({ address: ADDRESS, model: "  " })).toThrow(/Set a model name/);
  });
});
