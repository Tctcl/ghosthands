import { flowNodes, flowSchema, flowShapeProblems, type Flow, type FlowNode, type FlowProblem } from "./format.js";
import { issueMessage, nodeIdAtPath, type SchemaIssue } from "./issue.js";
import { getPiece, type PieceData, type PieceDefinition } from "./pieces.js";

export type { FlowProblem } from "./format.js";

export type FlowCheckResult =
  | { readonly ok: true; readonly flow: Flow }
  | { readonly ok: false; readonly problems: readonly FlowProblem[] };

function schemaProblem(input: unknown, issue: SchemaIssue): FlowProblem {
  const node = nodeIdAtPath(input, issue.path);
  const message = issueMessage(issue);
  return node === undefined ? { message } : { node, message };
}

function listNames(names: readonly PieceData[]): string {
  const quoted = names.map((name) => `"${name}"`);
  const last = quoted[quoted.length - 1] ?? "";
  if (quoted.length <= 1) return last;
  return `${quoted.slice(0, -1).join(", ")} and ${last}`;
}

function settingsMessage(node: FlowNode, definition: PieceDefinition, issue: SchemaIssue): string {
  if (issue.code === "unrecognized_keys" && issue.keys !== undefined && issue.keys.length > 0) {
    const names = issue.keys.map((key) => `"${key}"`).join(", ");
    return `Piece "${definition.title}" has no setting${issue.keys.length === 1 ? "" : "s"} ${names}. Remove ${issue.keys.length === 1 ? "it" : "them"} from node "${node.id}".`;
  }
  return `Node "${node.id}": ${issue.message}`;
}

function checkSettings(node: FlowNode, definition: PieceDefinition, problems: FlowProblem[]): void {
  const parsed = definition.settings.safeParse(node.settings ?? {});
  if (parsed.success) return;
  for (const issue of parsed.error.issues) {
    problems.push({ node: node.id, message: settingsMessage(node, definition, issue) });
  }
}

function checkChildren(node: FlowNode, definition: PieceDefinition, problems: FlowProblem[]): void {
  const children = node.children;
  if (definition.children === undefined) {
    if (children !== undefined) {
      problems.push({
        node: node.id,
        message: `Node "${node.id}" is a "${node.piece}" piece, so it cannot have children. Remove its children.`,
      });
    }
    return;
  }
  const count = children?.length ?? 0;
  if (count < definition.children.min) {
    problems.push({
      node: node.id,
      message: `Node "${node.id}" is a "${node.piece}" piece and needs at least ${definition.children.min} child${definition.children.min === 1 ? "" : "ren"}. Add one.`,
    });
  }
}

const ENDING_PIECES: ReadonlySet<string> = new Set(["hand_back", "replay"]);

interface Cause {
  readonly kind: "page" | "stale";
  readonly title: string;
}

interface Effect {
  readonly adds: ReadonlySet<PieceData>;
  readonly removes: ReadonlyMap<PieceData, Cause>;
}

interface FlowState {
  readonly available: ReadonlySet<PieceData>;
  readonly usedUp: ReadonlyMap<PieceData, Cause>;
}

function causeFor(node: FlowNode, definition: PieceDefinition): Cause {
  return node.piece === "act" || node.piece === "replay"
    ? { kind: "page", title: definition.title }
    : { kind: "stale", title: definition.title };
}

function composeEffects(first: Effect, second: Effect): Effect {
  const removes = new Map(first.removes);
  for (const [item, cause] of second.removes) removes.set(item, cause);
  const adds = new Set<PieceData>();
  for (const item of first.adds) {
    if (!second.removes.has(item)) adds.add(item);
  }
  for (const item of second.adds) adds.add(item);
  return { adds, removes };
}

function staticEffect(node: FlowNode): Effect {
  const definition = getPiece(node.piece);
  if (definition === undefined) return { adds: new Set(), removes: new Map() };
  const children = node.children ?? [];
  if (definition.children === undefined) {
    const removes = new Map<PieceData, Cause>();
    if (definition.uses_up.length > 0) {
      const cause = causeFor(node, definition);
      for (const item of definition.uses_up) removes.set(item, cause);
    }
    return { adds: new Set(definition.gives), removes };
  }
  if (node.piece === "first_that_works") {
    const removes = new Map<PieceData, Cause>();
    let adds: Set<PieceData> | undefined;
    for (const child of children) {
      if (ENDING_PIECES.has(child.piece)) continue;
      const effect = staticEffect(child);
      for (const [item, cause] of effect.removes) {
        if (!removes.has(item)) removes.set(item, cause);
      }
      if (adds === undefined) {
        adds = new Set(effect.adds);
      } else {
        for (const item of adds) {
          if (!effect.adds.has(item)) adds.delete(item);
        }
      }
    }
    return { adds: adds ?? new Set(), removes };
  }
  let effect: Effect = { adds: new Set(), removes: new Map() };
  for (const child of children) {
    effect = composeEffects(effect, staticEffect(child));
  }
  return effect;
}

function applyEffect(effect: Effect, state: FlowState): FlowState {
  const available = new Set(state.available);
  const usedUp = new Map(state.usedUp);
  for (const [item, cause] of effect.removes) {
    available.delete(item);
    usedUp.set(item, cause);
  }
  for (const item of effect.adds) {
    available.add(item);
    usedUp.delete(item);
  }
  return { available, usedUp };
}

function applyRemoves(state: FlowState, removes: ReadonlyMap<PieceData, Cause>): FlowState {
  const available = new Set(state.available);
  const usedUp = new Map(state.usedUp);
  for (const [item, cause] of removes) {
    available.delete(item);
    usedUp.set(item, cause);
  }
  return { available, usedUp };
}

const DATA_FIX: Readonly<Record<PieceData, string>> = {
  screen: "read the screen again",
  choices: "list the choices again",
  answer: "pick an answer again",
};

function joinPhrases(phrases: readonly string[]): string {
  if (phrases.length <= 1) return phrases[0] ?? "";
  const last = phrases[phrases.length - 1] ?? "";
  return `${phrases.slice(0, -1).join(", ")} and ${last}`;
}

function reportMissing(
  node: FlowNode,
  missing: readonly PieceData[],
  usedUp: ReadonlyMap<PieceData, Cause>,
  problems: FlowProblem[],
): void {
  const groups = new Map<string, { cause: Cause; items: PieceData[] }>();
  const neverGiven: PieceData[] = [];
  for (const item of missing) {
    const cause = usedUp.get(item);
    if (cause === undefined) {
      neverGiven.push(item);
      continue;
    }
    const key = `${cause.kind}:${cause.title}`;
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { cause, items: [item] });
    } else {
      group.items.push(item);
    }
  }
  for (const group of groups.values()) {
    const fixes = joinPhrases(group.items.map((item) => DATA_FIX[item]));
    const message =
      group.cause.kind === "page"
        ? `"${group.cause.title}" changes the page, so ${fixes} before node "${node.id}".`
        : `"${group.cause.title}" uses up the old data, so ${fixes} before node "${node.id}".`;
    problems.push({ node: node.id, message });
  }
  if (neverGiven.length > 0) {
    const names = listNames(neverGiven);
    problems.push({
      node: node.id,
      message: `Needs ${names} here, but nothing earlier in the flow gives ${names}. Add a piece that gives ${names} before node "${node.id}".`,
    });
  }
}

function checkNode(node: FlowNode, start: FlowState, problems: FlowProblem[]): FlowState {
  const definition = getPiece(node.piece);
  if (definition === undefined) return start;
  const missing = definition.needs.filter((need) => !start.available.has(need));
  if (missing.length > 0) reportMissing(node, missing, start.usedUp, problems);
  const children = node.children ?? [];
  if (definition.children === undefined) {
    return applyEffect(staticEffect(node), start);
  }
  if (node.piece === "first_that_works") {
    // A branch that failed may already have tapped, so the next one can't trust what that used up.
    let current = start;
    for (const child of children) {
      checkNode(child, current, problems);
      current = applyRemoves(current, staticEffect(child).removes);
    }
    return applyEffect(staticEffect(node), start);
  }
  if (node.piece === "repeat") {
    const round = staticEffect(node);
    let current = applyRemoves(start, round.removes);
    for (const child of children) {
      current = checkNode(child, current, problems);
    }
    return current;
  }
  let current = start;
  for (const child of children) {
    current = checkNode(child, current, problems);
  }
  return current;
}

function checkSemantics(flow: Flow): FlowProblem[] {
  const problems: FlowProblem[] = [];
  const seenIds = new Set<string>();
  for (const entry of flowNodes(flow)) {
    const node = entry.node;
    if (seenIds.has(node.id)) {
      problems.push({
        node: node.id,
        message: `Node id "${node.id}" is used more than once. Give each node its own id.`,
      });
    } else {
      seenIds.add(node.id);
    }
    const definition = getPiece(node.piece);
    if (definition === undefined) {
      problems.push({
        node: node.id,
        message: `Unknown piece "${node.piece}". Use one of the pieces in the catalogue.`,
      });
      continue;
    }
    checkSettings(node, definition, problems);
    checkChildren(node, definition, problems);
  }
  checkNode(flow.root, { available: new Set(), usedUp: new Map() }, problems);
  return problems;
}

/** Checks a flow's schema and whether its pieces fit together in running order. Never throws. */
export function checkFlow(input: unknown): FlowCheckResult {
  try {
    const shape = flowShapeProblems(input);
    if (shape.length > 0) return { ok: false, problems: shape };
    const parsed = flowSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, problems: parsed.error.issues.map((issue) => schemaProblem(input, issue)) };
    }
    const problems = checkSemantics(parsed.data);
    if (problems.length > 0) return { ok: false, problems };
    return { ok: true, flow: parsed.data };
  } catch {
    return { ok: false, problems: [{ message: "The flow could not be read. Check that it is plain JSON." }] };
  }
}
