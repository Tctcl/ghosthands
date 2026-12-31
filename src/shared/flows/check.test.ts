import { describe, expect, it } from "vitest";
import { checkFlow, type FlowProblem } from "./check.js";
import { smallModelsFirstFlow } from "./official.js";

function problemsOf(input: unknown): readonly FlowProblem[] {
  const result = checkFlow(input);
  return result.ok ? [] : result.problems;
}

function flowWith(root: unknown): unknown {
  return { format: 1, id: "test-flow", title: "Test flow", root };
}

const read = { id: "read", piece: "read_screen", title: "Read" };
const check = { id: "done", piece: "check_done", title: "Goal met?" };
const list = { id: "list", piece: "list_choices", title: "List choices" };
const fast = { id: "fast", piece: "decision_model", title: "Fast" };
const careful = { id: "careful", piece: "chat_model", title: "Careful" };
const act = { id: "act", piece: "act", title: "Do it" };

describe("checkFlow", () => {
  it("accepts the official small-models-first flow", () => {
    expect(smallModelsFirstFlow.id).toBe("small-models-first");
    expect(problemsOf(smallModelsFirstFlow)).toEqual([]);
  });

  it("reports schema problems with the node they belong to", () => {
    const problems = problemsOf({
      format: 1,
      id: "bad",
      title: "Bad",
      root: { id: "read", piece: "read_screen", title: "x".repeat(81) },
    });
    expect(problems[0]?.node).toBe("read");
    expect(problems[0]?.message).toMatch(/80/);
  });

  it("rejects unknown pieces", () => {
    const problems = problemsOf(flowWith({ id: "x", piece: "go_to_page", title: "Go" }));
    expect(problems[0]?.node).toBe("x");
    expect(problems[0]?.message).toMatch(/Unknown piece "go_to_page"/);
  });

  it("rejects unknown settings and bad setting values", () => {
    const unknown = problemsOf(
      flowWith({ id: "loop", piece: "repeat", title: "Loop", settings: { max_steps: 5, url: "x" }, children: [read] }),
    );
    expect(unknown[0]?.node).toBe("loop");
    expect(unknown[0]?.message).toMatch(/no setting "url"/);
    const bad = problemsOf(
      flowWith({ id: "loop", piece: "repeat", title: "Loop", settings: { max_steps: 99 }, children: [read] }),
    );
    expect(bad[0]?.message).toMatch(/max_steps/);
  });

  it("rejects duplicate node ids", () => {
    const problems = problemsOf(
      flowWith({ id: "all", piece: "all_in_order", title: "All", children: [read, { ...read, title: "Read again" }] }),
    );
    expect(problems.some((problem) => problem.message.includes("used more than once"))).toBe(true);
  });

  it("checks children are allowed and present", () => {
    const leafWithChild = problemsOf(flowWith({ ...read, children: [list] }));
    expect(leafWithChild[0]?.message).toMatch(/cannot have children/);
    const noChildren = problemsOf(flowWith({ id: "all", piece: "all_in_order", title: "All" }));
    expect(noChildren[0]?.message).toMatch(/needs at least 1 child/);
    const emptyChildren = problemsOf(flowWith({ id: "all", piece: "all_in_order", title: "All", children: [] }));
    expect(emptyChildren.length).toBeGreaterThan(0);
  });

  it("checks that needs were given earlier", () => {
    const noScreen = problemsOf(flowWith(list));
    expect(noScreen[0]?.message).toContain('"screen"');
    const noChoices = problemsOf(flowWith(fast));
    expect(noChoices[0]?.message).toContain('"choices"');
    const noAnswer = problemsOf(
      flowWith({ id: "all", piece: "all_in_order", title: "All", children: [read, list] }),
    );
    expect(noAnswer).toEqual([]);
    const actAlone = problemsOf(flowWith(act));
    expect(actAlone[0]?.message).toContain('"choices"');
    expect(actAlone[0]?.message).toContain('"answer"');
  });

  it("passes values through all_in_order and repeat in running order", () => {
    const ordered = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          check,
          {
            id: "nested",
            piece: "all_in_order",
            title: "Nested",
            children: [list, { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] }],
          },
          act,
        ],
      }),
    );
    expect(ordered).toEqual([]);

    const loop = problemsOf(
      flowWith({
        id: "loop",
        piece: "repeat",
        title: "Loop",
        children: [read, check, list, { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] }, act],
      }),
    );
    expect(loop).toEqual([]);
  });

  it("gives only what all children that can succeed give from first_that_works", () => {
    const answer = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] },
          act,
        ],
      }),
    );
    expect(answer).toEqual([]);

    const shared = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          { id: "pick", piece: "first_that_works", title: "Pick", children: [read, { ...read, id: "read2" }] },
          check,
        ],
      }),
    );
    expect(shared).toEqual([]);

    const onlyCommon = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [check, fast] },
          act,
        ],
      }),
    );
    expect(onlyCommon[0]?.node).toBe("act");
    expect(onlyCommon[0]?.message).toContain("answer");

    const insideNoCarry = problemsOf(
      flowWith({ id: "pick", piece: "first_that_works", title: "Pick", children: [read, list] }),
    );
    expect(insideNoCarry.some((problem) => problem.node === "list")).toBe(true);
  });

  it("does not count replay or hand_back in first_that_works gives", () => {
    const replay = { id: "remembered", piece: "replay", title: "Remembered" };
    const handBack = { id: "agent", piece: "hand_back", title: "Hand back" };
    const problems = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful, replay, handBack] },
          act,
        ],
      }),
    );
    expect(problems).toEqual([]);
  });

  it("does not trust the old page after a branch that tapped and then failed", () => {
    const afterFailedBranch = (first: unknown): readonly FlowProblem[] =>
      problemsOf(
        flowWith({
          id: "all",
          piece: "all_in_order",
          title: "All",
          children: [read, list, fast, { id: "try", piece: "first_that_works", title: "Try", children: [first, { ...act, id: "act2" }] }],
        }),
      );
    const tapped = afterFailedBranch({ id: "tap", piece: "all_in_order", title: "Tap", children: [act, { ...read, id: "read2" }, { ...check, id: "done2" }] });
    expect(tapped.map((problem) => problem.node)).toContain("act2");
    const replayed = afterFailedBranch({ id: "remembered", piece: "replay", title: "Remembered steps" });
    expect(replayed.map((problem) => problem.node)).toContain("act2");
    expect(afterFailedBranch(check)).toEqual([]);
  });

  it("uses up page data after act", () => {
    const actAgain = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [read, list, { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] }, act, { ...act, id: "act2", title: "Do it again" }],
      }),
    );
    expect(actAgain[0]?.node).toBe("act2");
    expect(actAgain[0]?.message).toMatch(/changes the page/);
    expect(actAgain[0]?.message).toContain("pick an answer again");

    const checkAfterAct = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [read, list, { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] }, act, check],
      }),
    );
    expect(checkAfterAct[0]?.node).toBe("done");
    expect(checkAfterAct[0]?.message).toMatch(/changes the page/);
    expect(checkAfterAct[0]?.message).toMatch(/read the screen again/);
  });

  it("uses up choices and answer when reading or listing again", () => {
    const readAgain = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] },
          { ...read, id: "read2", title: "Read again" },
          act,
        ],
      }),
    );
    expect(readAgain[0]?.node).toBe("act");
    expect(readAgain[0]?.message).toContain("choices");

    const listAgain = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] },
          { ...list, id: "list2", title: "List again" },
          act,
        ],
      }),
    );
    expect(listAgain[0]?.node).toBe("act");
    expect(listAgain[0]?.message).toContain("answer");
  });

  it("uses up data after act deep inside a child", () => {
    const nested = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          { id: "pick", piece: "first_that_works", title: "Pick", children: [fast, careful] },
          { id: "inner", piece: "all_in_order", title: "Inner", children: [act] },
          check,
        ],
      }),
    );
    expect(nested[0]?.node).toBe("done");
    expect(nested[0]?.message).toMatch(/changes the page/);
  });

  it("uses up data if any branch of first_that_works can use it", () => {
    const branchAct = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [
          read,
          list,
          {
            id: "pick",
            piece: "first_that_works",
            title: "Pick",
            children: [
              { id: "ask", piece: "chat_model", title: "Ask" },
              { id: "ask-act", piece: "all_in_order", title: "Ask then act", children: [{ id: "ask2", piece: "chat_model", title: "Ask" }, act] },
            ],
          },
          check,
        ],
      }),
    );
    expect(branchAct[0]?.node).toBe("done");
    expect(branchAct[0]?.message).toMatch(/changes the page/);
  });

  it("starts each repeat round without what one round uses up", () => {
    const ruined = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [read, { id: "loop", piece: "repeat", title: "Loop", children: [check, act] }],
      }),
    );
    expect(ruined.some((problem) => problem.message.includes("read the screen again"))).toBe(true);

    const survives = problemsOf(
      flowWith({
        id: "all",
        piece: "all_in_order",
        title: "All",
        children: [read, { id: "loop", piece: "repeat", title: "Loop", children: [check] }],
      }),
    );
    expect(survives).toEqual([]);
  });

  it("never throws on deep, cyclic or huge input", () => {
    let deep: Record<string, unknown> = read;
    for (let index = 0; index < 300; index += 1) {
      deep = { id: `n${index}`, piece: "all_in_order", title: "Node", children: [deep] };
    }
    expect(problemsOf(flowWith(deep)).length).toBeGreaterThan(0);

    const cyclicChild: Record<string, unknown> = { id: "root", piece: "all_in_order", title: "Root" };
    cyclicChild.children = [cyclicChild];
    expect(problemsOf(flowWith(cyclicChild)).length).toBeGreaterThan(0);

    const hugeChildren = Array.from({ length: 2000 }, (_, index) => ({
      id: `read${index}`,
      piece: "read_screen",
      title: "Read",
    }));
    expect(problemsOf(flowWith({ id: "root", piece: "all_in_order", title: "Root", children: hugeChildren })).length).toBeGreaterThan(0);

    const hugeTitle = problemsOf(flowWith({ ...read, title: "x".repeat(100_000) }));
    expect(hugeTitle.length).toBeGreaterThan(0);
  });
});
