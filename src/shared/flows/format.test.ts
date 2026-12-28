import { describe, expect, it } from "vitest";
import { canonicalFlow, findNode, flowNodes, flowSchema, type Flow } from "./format.js";

function minimalFlow(): Flow {
  return {
    format: 1,
    id: "smoke",
    title: "Smoke flow",
    root: {
      id: "read",
      piece: "read_screen",
      title: "Read the screen",
    },
  };
}

function nestedFlow(depth: number): unknown {
  let node: Record<string, unknown> = {
    id: "leaf",
    piece: "read_screen",
    title: "Leaf",
  };
  for (let level = depth; level >= 0; level -= 1) {
    node = {
      id: `level-${level}`,
      piece: "all_in_order",
      title: `Level ${level}`,
      children: [node],
    };
  }
  return { format: 1, id: "deep", title: "Deep", root: node };
}

describe("flow format schema", () => {
  it("accepts a plain valid flow", () => {
    const result = flowSchema.safeParse(minimalFlow());
    expect(result.success).toBe(true);
  });

  it("rejects fields that only belonged to the mock-up", () => {
    const withTopLevel = { ...minimalFlow(), always_on: ["Pause"] };
    expect(flowSchema.safeParse(withTopLevel).success).toBe(false);
    const flow = minimalFlow();
    const withNodeField = {
      ...flow,
      root: { ...flow.root, in_recording: false },
    };
    expect(flowSchema.safeParse(withNodeField).success).toBe(false);
  });

  it("checks ids, titles and about lengths", () => {
    const flow = minimalFlow();
    expect(flowSchema.safeParse({ ...flow, id: "Small-Models" }).success).toBe(false);
    expect(flowSchema.safeParse({ ...flow, id: "small-models" }).success).toBe(true);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, id: "pick_fast" } }).success).toBe(true);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, id: "Pick-fast" } }).success).toBe(false);
    expect(flowSchema.safeParse({ ...flow, title: "x".repeat(80) }).success).toBe(true);
    expect(flowSchema.safeParse({ ...flow, title: "x".repeat(81) }).success).toBe(false);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, about: "x".repeat(300) } }).success).toBe(true);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, about: "x".repeat(301) } }).success).toBe(false);
  });

  it("limits the flow to 100 nodes", () => {
    const children = Array.from({ length: 99 }, (_, index) => ({
      id: `read-${index}`,
      piece: "read_screen",
      title: "Read",
    }));
    const atLimit = flowSchema.safeParse({
      format: 1,
      id: "many",
      title: "Many",
      root: { id: "root", piece: "all_in_order", title: "Root", children },
    });
    expect(atLimit.success).toBe(true);
    const overLimit = flowSchema.safeParse({
      format: 1,
      id: "many",
      title: "Many",
      root: { id: "root", piece: "all_in_order", title: "Root", children: [...children, children[0]] },
    });
    expect(overLimit.success).toBe(false);
  });

  it("limits nesting to depth 8", () => {
    expect(flowSchema.safeParse(nestedFlow(7)).success).toBe(true);
    expect(flowSchema.safeParse(nestedFlow(8)).success).toBe(false);
  });

  it("rejects unknown fields everywhere", () => {
    const flow = minimalFlow();
    expect(flowSchema.safeParse({ ...flow, extra: true }).success).toBe(false);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, children: [], extra: true } }).success).toBe(false);
    expect(flowSchema.safeParse({ ...flow, root: { ...flow.root, settings: [] } }).success).toBe(false);
  });
});

describe("flow node helpers", () => {
  const flow: Flow = {
    format: 1,
    id: "walk",
    title: "Walk",
    root: {
      id: "root",
      piece: "first_that_works",
      title: "Root",
      children: [
        { id: "first", piece: "read_screen", title: "First" },
        {
          id: "second",
          piece: "all_in_order",
          title: "Second",
          children: [{ id: "third", piece: "replay", title: "Third" }],
        },
      ],
    },
  };

  it("lists nodes in running order with parent and depth", () => {
    expect(flowNodes(flow).map((entry) => [entry.node.id, entry.parent, entry.depth])).toEqual([
      ["root", undefined, 0],
      ["first", "root", 1],
      ["second", "root", 1],
      ["third", "second", 2],
    ]);
  });

  it("finds a node by id", () => {
    expect(findNode(flow, "third")?.title).toBe("Third");
    expect(findNode(flow, "missing")).toBeUndefined();
  });
});

describe("canonicalFlow", () => {
  it("leaves out titles and about text and fills in default settings", () => {
    const flow: Flow = {
      format: 1,
      id: "smoke",
      title: "One title",
      about: "Not part of the hash",
      root: {
        id: "read",
        piece: "read_screen",
        title: "A title",
        about: "Also not part of the hash",
      },
    };
    expect(canonicalFlow(flow)).toBe(
      '{"format":1,"id":"smoke","root":{"id":"read","piece":"read_screen","settings":{"wait_for_page":true}}}',
    );
  });

  it("is stable across different titles, field order and explicit defaults", () => {
    const first: Flow = {
      format: 1,
      id: "same",
      title: "First title",
      root: {
        id: "pick",
        piece: "first_that_works",
        title: "Pick",
        children: [
          { id: "fast", piece: "decision_model", title: "Fast", settings: { model: "d1-2B", needs: 0.5 } },
          { id: "careful", piece: "chat_model", title: "Careful", settings: { model: "Qwen3.5-4B" } },
        ],
      },
    };
    const second: Flow = {
      format: 1,
      id: "same",
      root: {
        children: [
          { settings: { needs: 0.5 }, title: "Other", piece: "decision_model", id: "fast" },
          { id: "careful", piece: "chat_model", title: "Different" },
        ],
        title: "Other",
        piece: "first_that_works",
        id: "pick",
      },
      title: "Second title",
    };
    expect(canonicalFlow(first)).toBe(canonicalFlow(second));
  });

  it("changes when behaviour changes", () => {
    const flow: Flow = {
      format: 1,
      id: "smoke",
      title: "Smoke",
      root: {
        id: "read",
        piece: "read_screen",
        title: "Read",
        settings: { wait_for_page: true },
      },
    };
    const changed: Flow = {
      ...flow,
      root: { ...flow.root, settings: { wait_for_page: false } },
    };
    expect(canonicalFlow(changed)).not.toBe(canonicalFlow(flow));
  });
});
