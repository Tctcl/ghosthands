import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

export type Do =
  | { readonly do: "click"; readonly role: string; readonly name: string; /** The first one after this text. */ readonly after?: string; readonly leaves?: true }
  | { readonly do: "fill"; readonly name: string; readonly text: string }
  | { readonly do: "select"; readonly name: string; readonly option: string }
  | { readonly do: "tick"; readonly name: string };

/** One tool call as the agent pays for it. */
export interface Call {
  readonly tool: string;
  readonly ms: number;
  readonly sentTokens: number;
  readonly answerTokens: number;
  readonly answerBytes: number;
  readonly error?: true;
}

export interface Line {
  readonly ref: string;
  readonly text: string;
}

const role = (step: Do): string => (step.do === "click" ? step.role : step.do === "fill" ? "textbox" : step.do === "select" ? "combobox" : "checkbox");

/**
 * An agent without a model: it reads only the text of the answers, looks when it doesn't know a number, and uses each
 * tool the way its description suggests. The subclasses hold what differs: how answers read and what fits in one call.
 */
export abstract class Hands {
  calls: Call[] = [];
  /** Things done to the page, however many calls they took. */
  actions = 0;
  /** What the agent knows of the page. */
  protected lines: Line[] = [];
  /** False when lines came one by one, so nobody knows what stands next to what. */
  protected inOrder = false;
  protected text = "";

  constructor(
    private readonly client: Client,
    private readonly count: (text: string) => number,
  ) {}

  abstract open(): Promise<void>;
  abstract go(address: string): Promise<void>;
  abstract look(): Promise<void>;
  abstract find(text: string): Promise<void>;
  abstract wait(text: string): Promise<void>;
  /** Clicks something that asks, and says yes. */
  abstract confirm(step: Do): Promise<void>;
  /** False when a step didn't work. The rest wasn't done then. */
  abstract do(...steps: readonly Do[]): Promise<boolean>;

  async close(): Promise<void> {
    await this.client.close();
  }

  /** Tries again with a new look, as the answers tell an agent to. */
  async persist(times: number, step: Do): Promise<void> {
    for (let left = times; left > 0; left -= 1) {
      if (await this.do(step)) return;
      this.forget();
    }
  }

  async read(pattern: RegExp): Promise<string> {
    if (!pattern.test(this.text)) await this.look();
    return pattern.exec(this.text)?.[1] ?? "";
  }

  async know(kind: string, name: string): Promise<void> {
    await this.refs([{ do: "click", role: kind, name }]);
  }

  protected forget(): void {
    this.lines = [];
    this.inOrder = false;
  }

  /** The numbers for these steps, after a look when one isn't known. */
  protected async refs(steps: readonly Do[]): Promise<string[]> {
    if (steps.some((step) => this.ref(step) === undefined)) await this.look();
    return steps.map((step) => {
      const ref = this.ref(step);
      if (ref === undefined) throw new Error(`No ${role(step)} ${step.name} in: ${this.text.slice(0, 500)}`);
      return ref;
    });
  }

  private ref(step: Do): string | undefined {
    let { lines } = this;
    if (step.do === "click" && step.after !== undefined) {
      const { after } = step;
      if (!this.inOrder) return undefined;
      const at = lines.findIndex(({ text }) => text.includes(after));
      if (at < 0) return undefined;
      lines = lines.slice(at);
    }
    return lines.find(({ ref, text }) => ref !== "" && text.includes(`${role(step)} "${step.name}"`))?.ref;
  }

  protected async call(tool: string, args: Readonly<Record<string, unknown>>): Promise<{ readonly text: string; readonly ok: boolean }> {
    const start = performance.now();
    const answer = await this.client.callTool({ name: tool, arguments: args });
    const ms = performance.now() - start;
    const text = (answer.content as readonly { readonly type: string; readonly text?: string }[]).map((part) => part.text ?? "").join("\n");
    const ok = answer.isError !== true;
    this.calls.push({
      tool,
      ms: Math.round(ms),
      sentTokens: this.count(JSON.stringify({ name: tool, arguments: args })),
      answerTokens: this.count(text),
      answerBytes: Buffer.byteLength(text),
      ...(ok ? {} : { error: true as const }),
    });
    this.text = text;
    return { text, ok };
  }
}

export class GhosthandsHands extends Hands {
  private browser = "";
  private state = "";

  async open(): Promise<void> {
    this.take((await this.call("browser_open", {})).text);
  }

  async go(address: string): Promise<void> {
    await this.act([{ do: "goto", address }]);
  }

  async look(): Promise<void> {
    this.take((await this.call("browser_look", { browser: this.browser })).text);
  }

  async find(text: string): Promise<void> {
    this.take((await this.call("browser_look", { browser: this.browser, find: text })).text);
    this.inOrder = false;
  }

  async wait(text: string): Promise<void> {
    if (!this.text.includes(text)) await this.act([{ do: "wait_for", text }]);
  }

  async confirm(step: Do): Promise<void> {
    await this.do(step);
    const dialog = /^dialog (\w+): /m.exec(this.text)?.[1];
    if (dialog !== undefined) await this.act([{ do: "answer", dialog, accept: true }]);
  }

  async do(...steps: readonly Do[]): Promise<boolean> {
    const refs = await this.refs(steps);
    return this.act(
      steps.map((step, index) => {
        const element = Number(refs[index]);
        if (step.do === "fill") return { do: "fill", element, text: step.text };
        if (step.do === "select") return { do: "select", element, option: step.option };
        return { do: "click", element, ...(step.do === "click" && step.leaves === true ? { expect: "navigation" } : {}) };
      }),
    );
  }

  private async act(actions: readonly Readonly<Record<string, unknown>>[]): Promise<boolean> {
    const { text } = await this.call("browser_act", { browser: this.browser, state: this.state, actions });
    const done = Number(/^(\d+) of/.exec(text)?.[1] ?? 0);
    this.actions += done;
    this.take(text);
    return done === actions.length;
  }

  private take(text: string): void {
    const head = /^(browser-\d), state (\w+)(, changes since)?/m.exec(text);
    if (head === null) return this.forget();
    [, this.browser = "", this.state = ""] = head;
    const found = text.split("\n").flatMap((line): Line[] => {
      const ref = /^(\d+) \w+/.exec(line)?.[1];
      return ref === undefined || / of \d+ done\.$/.test(line) ? [] : [{ ref, text: line }];
    });
    if (head[3] === undefined) {
      this.lines = found;
      this.inOrder = true;
      return;
    }
    const gone = (/^gone: (.*)$/m.exec(text)?.[1] ?? "").split(", ").map((range) => range.split("-").map(Number));
    const left = this.lines.filter(({ ref }) => !gone.some(([from = 0, to = from]) => Number(ref) >= from && Number(ref) <= to));
    const fresh = found.filter(({ ref }) => !left.some((line) => line.ref === ref));
    this.lines = [...left.map((line) => found.find(({ ref }) => ref === line.ref) ?? line), ...fresh];
    if (fresh.length > 0) this.inOrder = false;
  }
}

const parse = (line: string): Line => ({ ref: /\[ref=(\w+)\]/.exec(line)?.[1] ?? "", text: line.trim() });

export class PlaywrightHands extends Hands {
  async open(): Promise<void> {
    // Its browser starts with the first call. That belongs to starting, as browser_open does.
    await this.call("browser_navigate", { url: "about:blank" });
  }

  async go(address: string): Promise<void> {
    await this.act("browser_navigate", { url: address }, 1);
  }

  async look(): Promise<void> {
    this.take((await this.call("browser_snapshot", {})).text);
  }

  async find(text: string): Promise<void> {
    const { text: answer } = await this.call("browser_find", { text });
    this.lines = answer.split("\n").filter((line) => line.includes("[ref=")).map(parse);
    this.inOrder = false;
  }

  async wait(text: string): Promise<void> {
    if (!this.text.includes(text)) await this.act("browser_wait_for", { text }, 1);
  }

  async confirm(step: Do): Promise<void> {
    await this.do(step);
    if (this.text.includes("browser_handle_dialog")) await this.act("browser_handle_dialog", { accept: true }, 1);
  }

  async do(...steps: readonly Do[]): Promise<boolean> {
    for (let index = 0; index < steps.length; ) {
      // Its own way to do several things at once: fields next to each other go into one call.
      const fields = steps.slice(index).findIndex((step) => step.do === "click");
      const many = fields < 0 ? steps.length - index : fields;
      const now = steps.slice(index, index + Math.max(1, many));
      const refs = await this.refs(now);
      if (!(await this.some(now, refs))) return false;
      index += now.length;
    }
    return true;
  }

  private some(steps: readonly Do[], refs: readonly string[]): Promise<boolean> {
    const [step] = steps;
    const [target] = refs;
    if (steps.length > 1) {
      const fields = steps.map((field, index) => ({
        target: refs[index],
        name: field.name,
        type: role(field),
        value: field.do === "fill" ? field.text : field.do === "select" ? field.option : "true",
      }));
      return this.act("browser_fill_form", { fields }, steps.length);
    }
    if (step?.do === "fill") return this.act("browser_type", { element: step.name, target, text: step.text }, 1);
    if (step?.do === "select") return this.act("browser_select_option", { element: step.name, target, values: [step.option] }, 1);
    return this.act("browser_click", { element: step?.name, target }, 1);
  }

  private async act(tool: string, args: Readonly<Record<string, unknown>>, actions: number): Promise<boolean> {
    const { text, ok } = await this.call(tool, args);
    if (ok) this.actions += actions;
    this.take(text);
    return ok;
  }

  private take(text: string): void {
    const whole = /```yaml\n([\s\S]*?)```/.exec(text)?.[1];
    if (whole !== undefined) {
      this.lines = whole.split("\n").map(parse);
      this.inOrder = true;
      return;
    }
    const diff = /```diff\n([\s\S]*?)```/.exec(text)?.[1]?.split("\n");
    if (diff !== undefined) {
      for (const line of diff) {
        if (!line.startsWith("-")) continue;
        const at = this.lines.findIndex((known) => known.text === line.slice(1).trim());
        if (at >= 0) this.lines.splice(at, 1);
      }
      const added = diff.filter((line) => line.startsWith("+")).map((line) => parse(line.slice(1)));
      this.lines.push(...added);
      if (added.length > 0) this.inOrder = false;
      return;
    }
    // Only a link to a file with the page: an agent on MCP alone has to ask for it.
    if (text.includes("### Snapshot")) this.forget();
  }
}
