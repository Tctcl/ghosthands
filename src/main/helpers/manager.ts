import { z } from "zod";
import type { AdapterSummary } from "../../shared/adapters/state.js";
import type { HelperCard } from "../../shared/helpers.js";
import type { PieceLooks } from "./board-picture.js";
import { ChessHelper, type ChessApp, type ChessHost } from "./chess-helper.js";
import type { HelperStore } from "./helper-store.js";
import { LICHESS } from "./lichess.js";
import type { HelperRoom } from "./locked-room.js";
import { watched, WorkLog } from "./work.js";
import { ScriptHelper, type Helper, type WrittenHelperHost } from "./written-helper.js";

/** Chess apps with a reader. The rules, the checks and the card are the same for all of them. */
const CHESS_APPS: readonly ChessApp[] = [LICHESS];
/** A helper nobody asked for this long goes away. */
const IDLE_MS = 5 * 60_000;

/** A chess move as an action, and nothing else that could be private text. */
export const CHESS_MOVE = /^play (O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?( anyway)?$/;

const looksSchema = z.record(z.string().regex(/^[KQRBNPkqrbnp]$/), z.array(z.string().regex(/^[012]{400}$/)).max(3));

/** What helpers remember between sessions, one text per name. */
export interface HelperFiles {
  read(name: string): string | undefined;
  write(name: string, content: string): void;
}

export interface HelperUser {
  readonly agentId: string;
  readonly agentName: string;
  readonly slot: number;
  readonly serial: string;
  readonly deviceName: string;
}

interface Running {
  readonly helper: Helper;
  readonly package: string;
  readonly user: HelperUser;
  readonly work: WorkLog;
  card: HelperCard | undefined;
  idle: ReturnType<typeof setTimeout> | undefined;
}

/** What helpers get from the hub. Built-in and written ones each use a part of it. */
export type HelperHost = Omit<ChessHost, "show" | "looks"> & Omit<WrittenHelperHost, "show">;

/** Runs built-in helpers and the ones the user allowed, and keeps the cards that show what each one does. */
export class HelperManager {
  private readonly running = new Map<string, Running>();

  constructor(
    private readonly files: HelperFiles | undefined,
    private readonly changed: (cards: readonly HelperCard[]) => void,
    private readonly written?: { readonly store: HelperStore; readonly room: HelperRoom },
  ) {}

  has(packageName: string | undefined): boolean {
    return packageName !== undefined && (this.builtIn(packageName) || this.written?.store.allowed(packageName) !== undefined);
  }

  builtIn(packageName: string): boolean {
    return CHESS_APPS.some((app) => app.package === packageName);
  }

  /** What list_adapters says about apps with a helper. */
  summaries(): AdapterSummary[] {
    const written = (this.written?.store.list() ?? [])
      .filter((item) => !this.builtIn(item.package))
      .map(({ package: packageName, allowed, waiting }) => ({
        package: packageName,
        name: `${(allowed ?? waiting)?.name ?? packageName} helper`,
        madeBy: (allowed ?? waiting)?.madeBy ?? "an agent",
        notes: [
          (allowed ?? waiting)?.about ?? "",
          allowed === undefined ? "Doesn't run yet: the user has to allow it in Settings, Helpers." : "Use read_state to see its values and actions.",
          allowed !== undefined && waiting !== undefined ? "A changed version waits for the user's OK." : "",
        ]
          .filter((part) => part !== "")
          .join(" "),
        screens: [],
        rules: [],
        learned: {},
      }));
    return [...HELPER_SUMMARIES, ...written];
  }

  /** Ends running copies, for example after the user allowed another version or took it back. */
  restart(packageName: string): void {
    for (const [id, entry] of this.running) if (entry.package === packageName) this.drop(id, entry);
  }

  cards(): readonly HelperCard[] {
    return [...this.running.values()].flatMap(({ card, work }) => (card === undefined ? [] : [{ ...card, work: work.state() }]));
  }

  /** The helper for an app, with everything it needs. The same one is used until nobody asks for it any more. */
  open(packageName: string, user: HelperUser, host: HelperHost): Helper {
    const app = CHESS_APPS.find((item) => item.package === packageName);
    const version = app === undefined ? this.written?.store.allowed(packageName) : undefined;
    const id = `${user.agentId} ${user.serial} ${packageName} ${version?.hash ?? ""}`;
    const known = this.running.get(id);
    if (known !== undefined) {
      this.keep(id, known);
      return known.helper;
    }
    const show =
      (title: string, appName: string, madeBy?: string) =>
      (part: Pick<HelperCard, "status" | "message" | "facts" | "caught">): void => {
        const entry = this.running.get(id);
        if (entry === undefined) return;
        entry.card = {
          id,
          title,
          app: appName,
          ...(madeBy === undefined ? {} : { madeBy }),
          agentName: user.agentName,
          slot: user.slot,
          serial: user.serial,
          deviceName: user.deviceName,
          ...part,
        };
        this.changed(this.cards());
      };
    const room = this.written?.room;
    const work = new WorkLog(host.now, () => this.changed(this.cards()), version === undefined ? undefined : () => room?.memoryMb?.());
    const measured: HelperHost = {
      ...host,
      nodes: () => work.measure("screen", () => host.nodes()),
      screen: () => work.measure("screen", () => host.screen()),
      look: (areas) => work.measure("pictures", () => host.look(areas)),
      checked: (ms) => work.done("rules", ms),
    };
    let helper: Helper;
    if (app !== undefined) helper = new ChessHelper(app, { ...measured, show: show("Chess", app.name), looks: this.looks(`${app.package}.json`) });
    else if (version !== undefined && room !== undefined) {
      const place: HelperRoom = { run: (code, call, input) => work.measure("code", () => room.run(code, call, input)), close: () => room.close() };
      helper = new ScriptHelper(version, place, { ...measured, show: show(version.name, packageName, version.madeBy) });
    } else throw new Error("There is no helper for this app.");
    helper = watched(helper, work, host.now, host.size);
    const entry: Running = { helper, package: packageName, user, work, card: undefined, idle: undefined };
    this.running.set(id, entry);
    this.keep(id, entry);
    return helper;
  }

  /** Shows that helpers stopped, for example on Pause. Their next use starts them again. */
  stop(message: string, agentId?: string): void {
    let any = false;
    for (const entry of this.running.values()) {
      if (entry.card === undefined || (agentId !== undefined && entry.user.agentId !== agentId)) continue;
      entry.card = { ...entry.card, status: "stopped", message };
      any = true;
    }
    if (any) this.changed(this.cards());
  }

  /** Takes away the helpers of an agent that left. */
  remove(agentId: string): void {
    for (const [id, entry] of this.running) if (entry.user.agentId === agentId) this.drop(id, entry);
  }

  private drop(id: string, entry: Running): void {
    clearTimeout(entry.idle);
    entry.work.close();
    this.running.delete(id);
    if (entry.card !== undefined) this.changed(this.cards());
  }

  private keep(id: string, entry: Running): void {
    clearTimeout(entry.idle);
    entry.idle = setTimeout(() => this.drop(id, entry), IDLE_MS);
    entry.idle.unref();
  }

  private looks(name: string): ChessHost["looks"] {
    let known: PieceLooks | undefined;
    return {
      get: () => (known ??= this.load(name)),
      set: (looks) => {
        known = looks;
        this.files?.write(name, `${JSON.stringify(looks)}\n`);
      },
    };
  }

  private load(name: string): PieceLooks {
    try {
      const parsed = looksSchema.safeParse(JSON.parse(this.files?.read(name) ?? "{}"));
      return parsed.success ? parsed.data : {};
    } catch {
      // A broken file only means the pieces are learned again.
      return {};
    }
  }
}

const HELPER_SUMMARIES: readonly AdapterSummary[] = CHESS_APPS.map((app) => ({
  package: app.package,
  name: `${app.name} chess helper`,
  notes:
    "Built in. Reads the whole board as text, checks a move for lost pieces before playing it and waits for the answer. Only for games against the app's own computer, never against people.",
  screens: [
    {
      name: "chess",
      stop: false,
      values: ["you", "turn", "move", "material", "check", "last", "result"],
      actions: ['play(a move, such as Nf3; add "anyway" after a warning)'],
    },
  ],
  rules: [],
  learned: {},
}));
