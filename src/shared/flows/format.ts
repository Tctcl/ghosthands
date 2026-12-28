import { z } from "zod";
import { isRecord } from "./issue.js";
import { getPiece } from "./pieces.js";

export const FLOW_FORMAT = 1;
export const MAX_FLOW_NODES = 100;
export const MAX_FLOW_DEPTH = 8;
export const MAX_TITLE_LENGTH = 80;
export const MAX_ABOUT_LENGTH = 300;
export const MAX_ID_LENGTH = 80;

export const flowIdSchema = z
  .string("Give the flow an id.")
  .min(1, "Give the flow an id.")
  .max(MAX_ID_LENGTH, "Keep the id to 80 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and single hyphens in the flow id.");

export const nodeIdSchema = z
  .string("Give the node an id.")
  .min(1, "Give the node an id.")
  .max(MAX_ID_LENGTH, "Keep the node id to 80 characters or fewer.")
  .regex(
    /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/,
    "Use lowercase letters, digits, hyphens and underscores in the node id.",
  );

export const titleSchema = z
  .string("Add a title.")
  .min(1, "Add a title.")
  .max(MAX_TITLE_LENGTH, "Keep the title to 80 characters or fewer.");

export const aboutSchema = z
  .string("Write the about text as a string.")
  .max(MAX_ABOUT_LENGTH, "Keep the about text to 300 characters or fewer.");

export const pieceNameSchema = z
  .string("Add a piece to the node.")
  .min(1, "Add a piece to the node.")
  .max(MAX_ID_LENGTH, "Keep the piece name to 80 characters or fewer.");

export interface FlowNode {
  readonly id: string;
  readonly piece: string;
  readonly title: string;
  readonly about?: string | undefined;
  readonly settings?: Record<string, unknown> | undefined;
  readonly children?: readonly FlowNode[] | undefined;
}

export const flowNodeSchema: z.ZodType<FlowNode> = z.lazy(() =>
  z
    .object(
      {
        id: nodeIdSchema,
        piece: pieceNameSchema,
        title: titleSchema,
        about: aboutSchema.optional(),
        settings: z.record(z.string(), z.unknown(), "Write settings as a map of names to values.").optional(),
        children: z
          .array(flowNodeSchema, "List the children in an array.")
          .max(MAX_FLOW_NODES, "A node can have at most 100 children.")
          .optional(),
      },
      "Write each node as an object.",
    )
    .strict(),
);

export const flowSchema = z
  .object(
    {
      format: z.literal(FLOW_FORMAT, "Only flow format 1 is supported."),
      id: flowIdSchema,
      title: titleSchema,
      about: aboutSchema.optional(),
      root: flowNodeSchema,
    },
    "Give the flow a root node.",
  )
  .strict()
  .superRefine((flow, ctx) => {
    const stack: { node: FlowNode; depth: number }[] = [{ node: flow.root, depth: 0 }];
    let count = 0;
    let tooMany = false;
    let tooDeep = false;
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      count += 1;
      if (count > MAX_FLOW_NODES) {
        tooMany = true;
        break;
      }
      if (current.depth > MAX_FLOW_DEPTH) {
        tooDeep = true;
        continue;
      }
      for (const child of current.node.children ?? []) {
        stack.push({ node: child, depth: current.depth + 1 });
      }
    }
    if (tooMany) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: "A flow can have at most 100 nodes. Split it into smaller flows.",
      });
    }
    if (tooDeep) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: "Keep the flow to 8 levels or fewer.",
      });
    }
  });

export type Flow = z.infer<typeof flowSchema>;

export interface FlowNodeEntry {
  readonly node: FlowNode;
  /** The id of the parent node, or undefined for the root. */
  readonly parent: string | undefined;
  /** The root is at depth 0. */
  readonly depth: number;
}

/** Every node in running order, with its parent id and depth. */
export function flowNodes(flow: Flow): FlowNodeEntry[] {
  const entries: FlowNodeEntry[] = [];
  const stack: { node: FlowNode; parent: string | undefined; depth: number }[] = [
    { node: flow.root, parent: undefined, depth: 0 },
  ];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    entries.push({ node: current.node, parent: current.parent, depth: current.depth });
    const children = current.node.children ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) {
        stack.push({ node: child, parent: current.node.id, depth: current.depth + 1 });
      }
    }
  }
  return entries;
}

export function findNode(flow: Flow, id: string): FlowNode | undefined {
  return flowNodes(flow).find((entry) => entry.node.id === id)?.node;
}

export interface FlowProblem {
  readonly node?: string;
  readonly message: string;
}

function nodeId(value: Record<string, unknown>): string | undefined {
  return typeof value.id === "string" ? value.id : undefined;
}

/**
 * Cheap, iterative checks for size, depth and loops before the recursive schema runs.
 * checkFlow calls this first so odd input cannot overflow the stack.
 */
export function flowShapeProblems(input: unknown): FlowProblem[] {
  if (!isRecord(input)) return [];
  const root = input.root;
  if (!isRecord(root)) return [];
  const problems: FlowProblem[] = [];
  const stack: { value: Record<string, unknown>; depth: number; ancestors: Set<object> }[] = [
    { value: root, depth: 0, ancestors: new Set() },
  ];
  let count = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current.ancestors.has(current.value)) {
      const id = nodeId(current.value);
      const message = "Nodes cannot contain themselves. Remove the loop.";
      problems.push(id === undefined ? { message } : { node: id, message });
      return problems;
    }
    count += 1;
    if (count > MAX_FLOW_NODES) {
      problems.push({ message: "A flow can have at most 100 nodes. Split it into smaller flows." });
      return problems;
    }
    if (current.depth > MAX_FLOW_DEPTH) {
      const id = nodeId(current.value);
      const message = "Keep the flow to 8 levels or fewer.";
      problems.push(id === undefined ? { message } : { node: id, message });
      return problems;
    }
    const children = current.value.children;
    if (!Array.isArray(children)) continue;
    if (children.length > MAX_FLOW_NODES) {
      problems.push({ message: "A flow can have at most 100 nodes. Split it into smaller flows." });
      return problems;
    }
    const ancestors = new Set(current.ancestors);
    ancestors.add(current.value);
    for (const child of children) {
      if (isRecord(child)) {
        stack.push({ value: child, depth: current.depth + 1, ancestors });
      }
    }
  }
  return problems;
}

function canonicalSettings(piece: string, settings: Record<string, unknown> | undefined): unknown {
  const definition = getPiece(piece);
  if (definition === undefined) return settings ?? {};
  return definition.settings.parse(settings ?? {});
}

function canonicalNode(node: FlowNode): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: node.id,
    piece: node.piece,
    settings: canonicalSettings(node.piece, node.settings),
  };
  if (node.children !== undefined) {
    out.children = node.children.map(canonicalNode);
  }
  return out;
}

function sortedJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).toSorted()) {
      out[key] = sortedJson(value[key]);
    }
    return out;
  }
  return value;
}

/**
 * A stable JSON text of the parts that change behaviour: format, ids, pieces,
 * settings with defaults filled in, and children. Titles and about texts are left out.
 */
export function canonicalFlow(flow: Flow): string {
  return JSON.stringify(
    sortedJson({
      format: flow.format,
      id: flow.id,
      root: canonicalNode(flow.root),
    }),
  );
}
