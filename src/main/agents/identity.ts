import type { ConnectedAgent } from "../../shared/agents.js";
import type { CursorLook } from "../../shared/cursors.js";
import type { AgentUsage } from "../../shared/tokens.js";

/** What the bearer token of a request identifies. Named tokens fix the name and colour. */
export type TokenIdentity =
  | { readonly kind: "shared" }
  | { readonly kind: "named"; readonly id: string; readonly name: string; readonly slot: number };

/** A live MCP session as the hub sees it. The nickname and colour slot follow the session. */
export interface AgentSession {
  readonly id: string;
  nickname: string;
  /** Cursor colour: agent-1 .. agent-6. New sessions get one of the first four. */
  slot: number;
  /** The hat and face the agent picked for its cursor. */
  look?: CursorLook;
  /** True when a named token identifies this session, not a self-chosen nickname. */
  verified?: boolean;
  /** True when set_nickname must not rename this session. */
  nameLocked?: boolean;
  /** The client asked for every tool up front instead of the short list. */
  allTools?: boolean;
  /** What it exchanged with Ghosthands so far. */
  usage?: AgentUsage;
  /** True after the user disconnects this session in the window. */
  ended?: boolean;
}

/** A new session before the hub has given it a nickname and colour, or a named token's session. */
export function createSession(id: string, identity?: TokenIdentity): AgentSession {
  if (identity?.kind === "named") {
    return {
      id,
      nickname: slugNickname(identity.name),
      slot: identity.slot,
      verified: true,
      nameLocked: true,
    };
  }
  return { id, nickname: "agent", slot: 1 };
}

/** The user's own actions are listed under this name, so no agent or script may take it. */
const USER_NICKNAME = "you";

/** Lowercase [a-z0-9-], at most 32 characters, with "agent" as the fallback. */
export function slugNickname(raw: string | undefined): string {
  const cleaned = (raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const shortened = cleaned.slice(0, 32).replace(/-+$/g, "");
  return shortened === "" || shortened === USER_NICKNAME ? "agent" : shortened;
}

/** Adds -2, -3, ... when another live session already has the nickname. */
export function uniqueNickname(base: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const prefix = base.slice(0, Math.max(1, 32 - suffix.length)).replace(/-+$/g, "");
    const candidate = `${prefix === "" ? "agent" : prefix}${suffix}`;
    if (!names.has(candidate)) return candidate;
  }
}

/** The lowest free colour slot, or the next one round-robin when all four are taken. */
export function nextSlot(used: readonly number[]): number {
  for (let slot = 1; slot <= 4; slot++) if (!used.includes(slot)) return slot;
  return (used.length % 4) + 1;
}

export function connectedAgents(sessions: Iterable<AgentSession>): ConnectedAgent[] {
  return [...sessions].map((session) => ({
    nickname: session.nickname,
    slot: session.slot,
    ...(session.look === undefined ? {} : { look: session.look }),
    ...(session.verified === true ? { verified: true } : {}),
    ...(session.usage === undefined ? {} : { usage: session.usage }),
  }));
}
