import { PassThrough, Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { JsonRpcClient, JsonRpcError, LineFramer, type JsonRpcHandler } from "./jsonrpc.js";

class CaptureWritable extends Writable {
  readonly chunks: string[] = [];
  override _write(chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    this.chunks.push(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    callback();
  }

  lines(): Record<string, unknown>[] {
    return this.chunks
      .join("")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }
}

function setup(handler: Partial<JsonRpcHandler> = {}): {
  client: JsonRpcClient;
  input: PassThrough;
  output: CaptureWritable;
} {
  const input = new PassThrough();
  const output = new CaptureWritable();
  const client = new JsonRpcClient(input, output, {
    request: handler.request ?? (() => null),
    notification: handler.notification ?? (() => undefined),
  });
  return { client, input, output };
}

describe("LineFramer", () => {
  it("reassembles messages split across chunks and splits several messages in one chunk", () => {
    const framer = new LineFramer();
    expect(framer.push('{"jsonrpc":"2.0","method":"one"')).toEqual([]);
    expect(framer.push('}\n{"jsonrpc":"2.0","method":"two"}\r\n\n')).toEqual([
      '{"jsonrpc":"2.0","method":"one"}',
      '{"jsonrpc":"2.0","method":"two"}',
    ]);
  });

  it("keeps split UTF-8 characters intact", () => {
    const framer = new LineFramer();
    const bytes = Buffer.from('{"text":"héllo"}\n', "utf8");
    const split = bytes.indexOf(Buffer.from("é", "utf8")) + 1;
    expect(framer.push(bytes.subarray(0, split))).toEqual([]);
    expect(framer.push(bytes.subarray(split))).toEqual(['{"text":"héllo"}']);
  });
});

describe("JsonRpcClient", () => {
  it("correlates responses even when split across chunks and multiple messages arrive together", async () => {
    const { client, input, output } = setup();
    const pending = client.request("initialize", { protocolVersion: 1 });
    const sent = output.lines();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } });

    input.write('{"jsonrpc":"2.0","id":1,"res');
    input.write('ult":{"protocolVersion":1}}\n{"jsonrpc":"2.0","method":"session/update","params":{"n":1}}\n');
    await expect(pending).resolves.toEqual({ protocolVersion: 1 });
  });

  it("routes notifications and answers requests from the agent", async () => {
    const notifications: Array<{ method: string; params: unknown }> = [];
    const { client, input, output } = setup({
      request: (method, _params) => {
        if (method === "session/request_permission") return { outcome: { outcome: "cancelled" } };
        throw new JsonRpcError(-32601, `Ghosthands does not support ${method}.`);
      },
      notification: (method, params) => notifications.push({ method, params }),
    });
    input.write(
      [
        '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s"}}',
        '{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{}}',
        '{"jsonrpc":"2.0","id":8,"method":"terminal/create","params":{}}',
        "not json at all",
        '{"jsonrpc":"2.0","id":99,"result":null}',
        "",
      ].join("\n"),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(notifications).toEqual([{ method: "session/update", params: { sessionId: "s" } }]);
    const replies = output.lines();
    expect(replies).toContainEqual({
      jsonrpc: "2.0",
      id: 7,
      result: { outcome: { outcome: "cancelled" } },
    });
    expect(replies).toContainEqual({
      jsonrpc: "2.0",
      id: 8,
      error: { code: -32601, message: "Ghosthands does not support terminal/create." },
    });
    client.close();
  });

  it("rejects pending requests with JSON-RPC errors and on close", async () => {
    const { client, input } = setup();
    const withError = client.request("session/new", {});
    input.write('{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"Authentication required."}}\n');
    await expect(withError).rejects.toMatchObject({ name: "JsonRpcError", code: -32000, message: "Authentication required." });

    const pending = client.request("session/prompt", {});
    client.close(new Error("The agent was stopped."));
    await expect(pending).rejects.toThrow("The agent was stopped.");
    expect(() => client.notify("session/cancel")).not.toThrow();
  });

  it("emits one newline-delimited JSON document per message", () => {
    const notify = vi.fn<(method: string, params: unknown) => void>();
    const { client, output } = setup({ notification: notify });
    client.notify("session/cancel", { sessionId: "abc" });
    expect(output.chunks.join("")).toBe('{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"abc"}}\n');
    expect(JSON.parse(output.chunks.join("").trim())).toEqual({
      jsonrpc: "2.0",
      method: "session/cancel",
      params: { sessionId: "abc" },
    });
  });
});
