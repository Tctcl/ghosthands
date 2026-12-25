import { z } from "zod";
import type { HelperCard } from "../../shared/helpers.js";
import type { PieceLooks } from "./board-picture.js";
import { ChessHelper, type ChessApp, type ChessHost } from "./chess-helper.js";
import { LICHESS } from "./lichess.js";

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
  readonly helper: ChessHelper;
  readonly user: HelperUser;
  card: HelperCard | undefined;
  idle: ReturnType<typeof setTimeout> | undefined;
}

/** Runs the helpers built into Ghosthands and keeps the cards that show what each one does. */
export class HelperManager {
  private readonly running = new Map<string, Running>();

  constructor(
    private readonly files: HelperFiles | undefined,
    private readonly changed: (cards: readonly HelperCard[]) => void,
  ) {}

  has(packageName: string | undefined): boolean {
    return CHESS_APPS.some((app) => app.package === packageName);
  }

  cards(): readonly HelperCard[] {
    return [...this.running.values()].flatMap(({ card }) => card ?? []);
  }

  chess(packageName: string, user: HelperUser, host: Omit<ChessHost, "show" | "looks">): ChessHelper {
    const app = CHESS_APPS.find((item) => item.package === packageName);
    if (app === undefined) throw new Error("There is no helper for this app.");
    const id = `${user.agentId} ${user.serial} ${packageName}`;
    const known = this.running.get(id);
    if (known !== undefined) {
      this.keep(id, known);
      return known.helper;
    }
    const helper = new ChessHelper(app, {
      ...host,
      show: (part) => {
        const entry = this.running.get(id);
        if (entry === undefined) return;
        entry.card = {
          id,
          title: "Chess",
          app: app.name,
          agentName: user.agentName,
          slot: user.slot,
          serial: user.serial,
          deviceName: user.deviceName,
          ...part,
        };
        this.changed(this.cards());
      },
      looks: this.looks(`${app.package}.json`),
    });
    const entry: Running = { helper, user, card: undefined, idle: undefined };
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

/** What list_adapters says about apps with a helper. */
export const HELPER_SUMMARIES = CHESS_APPS.map((app) => ({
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
