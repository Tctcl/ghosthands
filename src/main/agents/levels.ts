import { z } from "zod";
import { AGENT_LEVELS, DEFAULT_POLICY, policyFor, RISKY_KINDS, type AgentLevelsState, type AgentPolicy } from "../../shared/levels.js";

export interface LevelsFile {
  read(): string | undefined;
  write(text: string): void;
}

const nameSchema = z.string().min(1).max(64);
const levelSchema = z.enum(AGENT_LEVELS);
const kindsSchema = z.array(z.enum(RISKY_KINDS)).max(RISKY_KINDS.length);
const policySchema = z.object({ level: levelSchema, unasked: kindsSchema });
const fileSchema = z.object({
  shared: policySchema,
  named: z.array(policySchema.extend({ name: nameSchema })).max(1000),
  yoloExplained: z.boolean(),
  helpersInYolo: z.boolean().default(false),
});

/** The name of a token, or null for the shared one. */
export const agentPolicyRequestSchema = z.object({ name: nameSchema.nullable(), level: levelSchema, unasked: kindsSchema }).strict();

const NOTHING: AgentLevelsState = { shared: DEFAULT_POLICY, named: [], yoloExplained: false, helpersInYolo: false };

/** Remembers how much the agents of each token may do. A file that can't be read means Ask for all of them. */
export class AgentLevels {
  private current: AgentLevelsState;

  constructor(private readonly file: LevelsFile) {
    let raw: unknown;
    try {
      raw = JSON.parse(file.read() ?? "null");
    } catch {
      raw = undefined;
    }
    const parsed = fileSchema.safeParse(raw);
    this.current = parsed.success ? parsed.data : NOTHING;
  }

  state(): AgentLevelsState {
    return this.current;
  }

  policy(name: string | null): AgentPolicy {
    return policyFor(this.current, name);
  }

  set(name: string | null, { level, unasked }: AgentPolicy): void {
    const policy: AgentPolicy = { level, unasked: RISKY_KINDS.filter((kind) => unasked.includes(kind)) };
    const others = this.current.named.filter((entry) => entry.name !== name);
    this.save({
      shared: name === null ? policy : this.current.shared,
      named: name === null ? this.current.named : [...others, { name, ...policy }],
      yoloExplained: this.current.yoloExplained || level === "yolo",
      helpersInYolo: this.current.helpersInYolo,
    });
  }

  setHelpersInYolo(on: boolean): void {
    this.save({ ...this.current, helpersInYolo: on });
  }

  /** A later token with the same name starts at Ask. */
  remove(name: string): void {
    if (!this.current.named.some((entry) => entry.name === name)) return;
    this.save({ ...this.current, named: this.current.named.filter((entry) => entry.name !== name) });
  }

  private save(next: AgentLevelsState): void {
    this.file.write(JSON.stringify(next));
    this.current = next;
  }
}
