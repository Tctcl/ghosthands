import type { UsageReport } from "../../shared/usage/index.js";

export type SendOutcome = "sent" | "dropped" | "retry";

export interface UsageFetchInit {
  readonly method: "POST" | "DELETE";
  /** Only content-type, and only for a POST. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal: AbortSignal;
}

export type UsageFetch = (url: string, init: UsageFetchInit) => Promise<{ readonly status: number }>;

/** The real fetch: no cookies, and nothing sent beyond what the init holds. */
export const nodeUsageFetch: UsageFetch = async (url, init) => {
  const response = await fetch(url, {
    method: init.method,
    headers: init.headers,
    credentials: "omit",
    signal: init.signal,
    ...(init.body === undefined ? {} : { body: init.body }),
  });
  try {
    await response.text();
  } catch {
    // The status is all that matters here.
  }
  return { status: response.status };
};

/** Talks to the usage server. Answers map to: sent (2xx), dropped (other 4xx), retry (429, 5xx, no answer). */
export class UsageSender {
  constructor(
    private readonly endpoint: string,
    private readonly fetchImpl: UsageFetch,
    private readonly timeoutMs: number = 10_000,
  ) {}

  async sendReport(report: UsageReport): Promise<SendOutcome> {
    const status = await this.request("POST", `/v1/report`, JSON.stringify(report));
    if (status === undefined) return "retry";
    if (status >= 200 && status < 300) return "sent";
    if (status === 429) return "retry";
    if (status >= 400 && status < 500) return "dropped";
    return "retry";
  }

  /** True when the server deleted the run, or it was already gone. */
  async deleteRun(run: string): Promise<boolean> {
    const status = await this.request("DELETE", `/v1/runs/${run}`);
    return status !== undefined && status >= 200 && status < 300;
  }

  private async request(method: "POST" | "DELETE", path: string, body?: string): Promise<number | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const init: UsageFetchInit = {
        method,
        headers: method === "POST" ? { "content-type": "application/json" } : {},
        signal: controller.signal,
        ...(body === undefined ? {} : { body }),
      };
      const response = await this.fetchImpl(`${this.endpoint}${path}`, init);
      return response.status;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
}
