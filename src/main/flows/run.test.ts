import { describe, expect, it } from "vitest";
import type { Flow, FlowNode } from "../../shared/flows/format.js";
import { smallModelsFirstFlow } from "../../shared/flows/official.js";
import { checkRecording, flowEventSchema, type Recording } from "../../shared/flows/recording.js";
import type { PickerChoice } from "../picker/choices.js";
import {
  FlowEngine,
  MAX_RUN_ACTIONS,
  MAX_RUN_MODEL_CALLS,
  runFlow,
  type FlowHost,
} from "./run.js";
import { FlowRecorder } from "./recorder.js";
import { runAct } from "./pieces/act.js";
import type { FlowDecision, FlowReadResult, PieceContext, RunState } from "./types.js";
import type { UiNode } from "../ui-tree.js";

const APP = "com.example.app";
const SWITCH = "android.widget.Switch";
const BUTTON = "android.widget.Button";
const EDIT = "android.widget.EditText";

function uiNode(text: string, top: number, more: Partial<UiNode> = {}): UiNode {
  return {
    text,
    description: "",
    resourceId: "",
    className: BUTTON,
    packageName: APP,
    clickable: true,
    scrollable: false,
    focused: false,
    checked: undefined,
    enabled: true,
    visibleToUser: true,
    bounds: { left: 0, top, right: 1000, bottom: top + 80 },
    ...more,
  };
}

function button(label: string, top = 100, more: Partial<UiNode> = {}): UiNode {
  return uiNode(label, top, more);
}

function field(label: string, top = 100, more: Partial<UiNode> = {}): UiNode {
  return uiNode("", top, {
    className: EDIT,
    description: label,
    bounds: { left: 50, top, right: 950, bottom: top + 120 },
    ...more,
  });
}

function readResult(nodes: readonly UiNode[], extra: Partial<FlowReadResult> = {}): FlowReadResult {
  return { nodes, reads: 1, changed: true, ...extra };
}

function flow(root: FlowNode, id = "test-flow"): Flow {
  return { format: 1, id, title: "Test flow", root };
}

function leaf(id: string, piece: string, extra: Partial<FlowNode> = {}): FlowNode {
  return { id, piece, title: id, ...extra };
}

function nodeOf(id: string, children: readonly FlowNode[], settings?: Record<string, unknown>, piece = "all_in_order"): FlowNode {
  return {
    id,
    piece,
    title: id,
    ...(settings === undefined ? {} : { settings }),
    children,
  };
}

function hostOf(overrides: Partial<FlowHost> & Pick<FlowHost, "read">): FlowHost {
  return {
    act: () => undefined,
    decide: () => undefined,
    choose: () => undefined,
    ...overrides,
  };
}

function decision(number: number, probabilities: readonly { number: number; probability: number }[]): FlowDecision {
  return { number, probabilities };
}

function initialState(): RunState {
  return {
    nodes: undefined,
    screenText: [],
    choices: [],
    beforeSet: undefined,
    selection: undefined,
    lastChoice: undefined,
    lastAnswer: undefined,
    lastFailure: undefined,
    steps: [],
    tried: new Map(),
    returned: new Map(),
    opened: 0,
    actedSinceScreenCheck: false,
    invalid: 0,
    actions: 0,
    modelCalls: 0,
    round: 1,
    lastEventAt: 0,
    droppedEvents: 0,
  };
}

describe("flow pieces", () => {
  it("reads the screen and records its text and picture", async () => {
    const calls: { waitForPage: boolean }[] = [];
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: flow(leaf("read", "read_screen", { settings: { wait_for_page: false } })),
      goal: "Read",
      host: hostOf({
        read: (options) => {
          calls.push({ waitForPage: options.waitForPage });
          return readResult(
            [button("Open"), uiNode("Visible heading", 300, { clickable: false, className: "android.widget.TextView" })],
            { reads: 2, picture: "01.jpg" },
          );
        },
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("done");
    expect(calls).toEqual([{ waitForPage: false }]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      piece: "read_screen",
      node: "read",
      status: "ok",
      data: { picture: "01.jpg", reads: 2, changed: true, texts: ["Visible heading"] },
    });
  });

  it("checks done with done_when and ends on done", async () => {
    const events: Recording["events"] = [];
    const doneFlow = flow(nodeOf("all", [leaf("read", "read_screen"), leaf("done", "check_done")]));
    const yes = await runFlow({
      flow: doneFlow,
      goal: "Airplane on",
      doneWhen: { text: "Airplane mode", checked: true },
      host: hostOf({ read: () => readResult([button("Airplane mode", 100, { className: SWITCH, checked: true })]) }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(yes.state).toBe("done");
    const doneEvent = events.find((event) => event.piece === "check_done");
    expect(doneEvent).toMatchObject({ status: "yes", data: { done_when: { text: "Airplane mode", checked: true } } });

    const no = await runFlow({
      flow: flow(nodeOf("all", [leaf("read", "read_screen"), leaf("done", "check_done"), leaf("back", "hand_back")])),
      goal: "Airplane on",
      doneWhen: { text: "Airplane mode", checked: true },
      host: hostOf({ read: () => readResult([button("Airplane mode", 100, { className: SWITCH, checked: false })]) }),
    });
    expect(no.state).toBe("stuck");
  });

  it("lists choices and leaves out done, back and unasked switches with reasons", async () => {
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: flow(nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices")])),
      goal: "Open",
      wantedSwitch: { text: "Dark theme", checked: true },
      host: hostOf({
        read: () =>
          readResult([
            button("Open"),
            button("Dark theme", 200, { className: SWITCH, checked: false }),
            button("Wi-Fi", 300, { className: SWITCH, checked: false }),
          ]),
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("done");
    const list = events.find((event) => event.piece === "list_choices");
    expect(list?.data).toMatchObject({
      choices: expect.arrayContaining([
        { number: 1, text: "tap Open (Button)", x: 500, y: 140 },
        { number: 2, text: "tap Dark theme (Switch, unchecked)", x: 500, y: 240 },
      ]),
      left_out: [
        { text: "tap Wi-Fi (Switch, unchecked)", why: "switch_not_asked_for" },
        { text: "back", why: "nothing_to_go_back_to" },
        { text: "done", why: "code_checks_done" },
      ],
    });
  });

  it("decision_model works only when sure enough, and records the top probabilities", async () => {
    const listAnd = (piece: FlowNode): Flow => flow(
      nodeOf("all", [
        leaf("read", "read_screen"),
        leaf("list", "list_choices"),
        nodeOf("pick", [piece], undefined, "first_that_works"),
      ]),
    );
    const events: Recording["events"] = [];
    const sure = await runFlow({
      flow: listAnd(leaf("d1", "decision_model", { settings: { model: "d1-2B", needs: 0.5 } })),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        decide: () =>
          decision(1, [
            { number: 1, probability: 0.75678 },
            { number: 2, probability: 0.21 },
          ]),
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(sure.state).toBe("done");
    const picked = events.find((event) => event.piece === "decision_model");
    expect(picked).toMatchObject({
      status: "picked",
      data: { model: "d1-2B", needs: 0.5, number: 1, top: [{ number: 1, probability: 0.757 }, { number: 2, probability: 0.21 }] },
    });

    const unsureEvents: Recording["events"] = [];
    const unsure = await runFlow({
      flow: listAnd(leaf("d1", "decision_model", { settings: { model: "d1-2B", needs: 0.5 } })),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        decide: () => decision(1, [{ number: 1, probability: 0.3 }]),
      }),
      onEvent: (event) => {
        unsureEvents.push(event);
      },
    });
    expect(unsure.state).toBe("stuck");
    expect(unsureEvents.find((event) => event.piece === "decision_model")).toMatchObject({ status: "unsure" });
  });

  it("chat_model asks for one choice and acts on a valid one", async () => {
    const acts: string[] = [];
    const prompts: string[] = [];
    const result = await runFlow({
      flow: flow(
        nodeOf("all", [
          leaf("read", "read_screen"),
          leaf("list", "list_choices"),
          leaf("chat", "chat_model", { settings: { model: "Qwen3.5-4B" } }),
          leaf("act", "act"),
        ]),
      ),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: (_model, prompt, count) => {
          prompts.push(prompt);
          return count >= 1 ? 1 : undefined;
        },
        act: (_action, choice: PickerChoice) => {
          acts.push(choice.text);
        },
      }),
    });
    expect(result.state).toBe("done");
    expect(result.steps).toEqual(["tap Open (Button)"]);
    expect(acts).toEqual(["tap Open (Button)"]);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("1. tap Open (Button)");
  });

  it("replay without a host function fails and records nothing", async () => {
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: flow(nodeOf("goal", [leaf("remembered", "replay"), leaf("agent", "hand_back")], undefined, "first_that_works")),
      goal: "Open",
      host: hostOf({ read: () => readResult([]) }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("stuck");
    expect(events.some((event) => event.piece === "replay")).toBe(false);

    let replayCalls = 0;
    const worked = await runFlow({
      flow: flow(nodeOf("goal", [leaf("remembered", "replay"), leaf("agent", "hand_back")], undefined, "first_that_works")),
      goal: "Open",
      host: hostOf({
        read: () => readResult([]),
        replay: () => {
          replayCalls += 1;
          return true;
        },
      }),
    });
    expect(worked.state).toBe("done");
    expect(replayCalls).toBe(1);

    const failedEvents: Recording["events"] = [];
    const failed = await runFlow({
      flow: flow(nodeOf("goal", [leaf("remembered", "replay"), leaf("agent", "hand_back")], undefined, "first_that_works")),
      goal: "Open",
      host: hostOf({ read: () => readResult([]), replay: () => false }),
      onEvent: (event) => {
        failedEvents.push(event);
      },
    });
    expect(failed.state).toBe("stuck");
    expect(failedEvents.some((event) => event.piece === "replay" && event.status === "failed")).toBe(true);
  });

  it("hand_back ends the run", async () => {
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: flow(leaf("agent", "hand_back")),
      goal: "Open",
      host: hostOf({ read: () => readResult([]) }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("stuck");
    expect(events).toHaveLength(1);
    expect(events[0]?.piece).toBe("hand_back");
  });

  it("keeps order pieces nested in each other in the right order and records no order events", async () => {
    const calls: string[] = [];
    const nested = flow(
      nodeOf("all", [
        nodeOf(
          "either",
          [
            nodeOf("rounds", [leaf("again", "replay")], undefined, "repeat"),
            leaf("second", "replay"),
          ],
          undefined,
          "first_that_works",
        ),
        leaf("third", "replay"),
      ]),
    );
    const events: Recording["events"] = [];
    let count = 0;
    const result = await runFlow({
      flow: nested,
      goal: "Nested",
      host: hostOf({
        read: () => readResult([]),
        replay: () => {
          count += 1;
          calls.push(`replay-${count}`);
          return count >= 2;
        },
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(calls).toEqual(["replay-1", "replay-2", "replay-3"]);
    expect(result.state).toBe("done");
    expect(events.map((event) => event.piece)).toEqual(["replay", "replay", "replay"]);
    expect(events.map((event) => event.status)).toEqual(["failed", "ok", "ok"]);

    let secondCalls = 0;
    const failedFirst = await runFlow({
      flow: flow(
        nodeOf("all", [
          nodeOf("either", [leaf("first", "replay")], undefined, "first_that_works"),
          leaf("second", "replay"),
        ]),
      ),
      goal: "Order",
      host: hostOf({
        read: () => readResult([]),
        replay: () => {
          secondCalls += 1;
          return false;
        },
      }),
    });
    expect(failedFirst.state).toBe("stuck");
    expect(secondCalls).toBe(1);
  });

  it("d1 unsure asks the chat model", async () => {
    let decided = 0;
    let chosen = 0;
    let acted = 0;
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: smallModelsFirstFlow,
      goal: "Open",
      isDone: () => acted > 0,
      host: hostOf({
        read: () => readResult([button("Open")]),
        decide: () => {
          decided += 1;
          return decision(1, [{ number: 1, probability: 0.4 }]);
        },
        choose: () => {
          chosen += 1;
          return 1;
        },
        act: () => {
          acted += 1;
        },
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("done");
    expect(decided).toBe(1);
    expect(chosen).toBe(1);
    expect(acted).toBe(1);
    expect(events.map((event) => `${event.piece}:${event.status}`)).toEqual(
      expect.arrayContaining(["decision_model:unsure", "chat_model:picked", "act:ok"]),
    );
  });

  it("a model server that is down lets the next model in first_that_works answer, or ends with its error", async () => {
    let chosen = 0;
    let acted = 0;
    const fallback = await runFlow({
      flow: smallModelsFirstFlow,
      goal: "Open",
      isDone: () => acted > 0,
      host: hostOf({
        read: () => readResult([button("Open")]),
        decide: () => {
          throw new Error("d1 is not running");
        },
        choose: () => {
          chosen += 1;
          return 1;
        },
        act: () => {
          acted += 1;
        },
      }),
    });
    expect(fallback.state).toBe("done");
    expect(chosen).toBe(1);
    expect(acted).toBe(1);

    const down = await runFlow({
      flow: smallModelsFirstFlow,
      goal: "Open",
      isDone: () => false,
      host: hostOf({
        read: () => readResult([button("Open")]),
        decide: () => {
          throw new Error("d1 is not running");
        },
        choose: () => {
          throw new Error("chat is not running");
        },
      }),
    });
    expect(down.state).toBe("error");
    expect(down.message).toBe("chat is not running");
  });

  it("passes failures up the tree and hand_back uses the last failure", async () => {
    let chooses = 0;
    const modelInOrder = await runFlow({
      flow: flow(
        nodeOf(
          "goal",
          [
            nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")]),
            nodeOf("again", [leaf("read2", "read_screen"), leaf("list2", "list_choices"), leaf("chat2", "chat_model")]),
          ],
          undefined,
          "first_that_works",
        ),
      ),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          chooses += 1;
          if (chooses === 1) throw new Error("first model down");
          return 1;
        },
      }),
    });
    expect(modelInOrder.state).toBe("done");
    expect(chooses).toBe(2);

    let reads = 0;
    let invalidChooses = 0;
    const invalidInOrder = await runFlow({
      flow: flow(nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")])),
      goal: "Open",
      host: hostOf({
        read: () => {
          reads += 1;
          return readResult([button("Open")]);
        },
        choose: () => {
          invalidChooses += 1;
          return invalidChooses === 1 ? undefined : 99;
        },
      }),
    });
    expect(invalidInOrder.state).toBe("invalid_answer");
    expect(invalidInOrder.answer).toBe(99);
    expect(invalidChooses).toBe(2);
    expect(reads).toBe(1);

    const viaHandBack = async (
      makeFlow: () => Flow,
      host: FlowHost,
    ): Promise<{ state: string; message?: string; answer?: number }> => {
      const result = await runFlow({ flow: makeFlow(), goal: "Open", host });
      return result;
    };
    const handBackError = await viaHandBack(
      () =>
        flow(
          nodeOf(
            "goal",
            [
              nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")]),
              leaf("agent", "hand_back"),
            ],
            undefined,
            "first_that_works",
          ),
        ),
      hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          throw new Error("server down");
        },
      }),
    );
    expect(handBackError).toMatchObject({ state: "error", message: "server down" });

    let handBackInvalid = 0;
    const handBackInvalidResult = await viaHandBack(
      () =>
        flow(
          nodeOf(
            "goal",
            [
              nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")]),
              leaf("agent", "hand_back"),
            ],
            undefined,
            "first_that_works",
          ),
        ),
      hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          handBackInvalid += 1;
          return handBackInvalid === 1 ? undefined : 99;
        },
      }),
    );
    expect(handBackInvalidResult).toMatchObject({ state: "invalid_answer", answer: 99 });

    const plain = await runFlow({
      flow: flow(nodeOf("goal", [leaf("remembered", "replay"), leaf("agent", "hand_back")], undefined, "first_that_works")),
      goal: "Open",
      host: hostOf({ read: () => readResult([]), replay: () => false }),
    });
    expect(plain.state).toBe("stuck");

    let earlierErrorChooses = 0;
    const laterPlain = await runFlow({
      flow: flow(
        nodeOf(
          "goal",
          [
            nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")]),
            leaf("plain", "replay"),
            leaf("agent", "hand_back"),
          ],
          undefined,
          "first_that_works",
        ),
      ),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          earlierErrorChooses += 1;
          throw new Error("earlier failure");
        },
        replay: () => false,
      }),
    });
    expect(earlierErrorChooses).toBe(1);
    expect(laterPlain.state).toBe("stuck");

    const noHandBack = await runFlow({
      flow: flow(nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")])),
      goal: "Open",
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          throw new Error("root failure");
        },
      }),
    });
    expect(noHandBack).toMatchObject({ state: "error", message: "root failure" });
  });

  it("aborts before the next piece and before every act", async () => {
    const controller = new AbortController();
    const acts: string[] = [];
    const afterRead = await runFlow({
      flow: flow(
        nodeOf("all", [
          leaf("read", "read_screen"),
          leaf("list", "list_choices"),
          leaf("chat", "chat_model"),
          leaf("act", "act"),
        ]),
      ),
      goal: "Open",
      signal: controller.signal,
      host: hostOf({
        read: () => {
          controller.abort();
          return readResult([button("Open")]);
        },
        choose: () => 1,
        act: () => {
          acts.push("after read");
        },
      }),
    });
    expect(afterRead.state).toBe("cancelled");
    expect(acts).toEqual([]);

    const controller2 = new AbortController();
    const beforeAct = await runFlow({
      flow: flow(
        nodeOf("all", [
          leaf("read", "read_screen"),
          leaf("list", "list_choices"),
          leaf("chat", "chat_model"),
          leaf("act", "act"),
        ]),
      ),
      goal: "Open",
      signal: controller2.signal,
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          controller2.abort();
          throw new Error("stopped");
        },
        act: () => {
          acts.push("after choose");
        },
      }),
    });
    expect(beforeAct.state).toBe("cancelled");
    expect(acts).toEqual([]);
  });

  it("gives the signal to every host call", async () => {
    const controller = new AbortController();
    let readSignal: AbortSignal | undefined;
    let decideSignal: AbortSignal | undefined;
    let chooseSignal: AbortSignal | undefined;
    let actSignal: AbortSignal | undefined;
    let acted = 0;
    const result = await runFlow({
      flow: smallModelsFirstFlow,
      goal: "Open",
      isDone: () => acted > 0,
      signal: controller.signal,
      host: hostOf({
        read: (options) => {
          readSignal = options.signal;
          return readResult([button("Open")]);
        },
        decide: (_model, _input, signal) => {
          decideSignal = signal;
          return decision(1, [{ number: 1, probability: 0.4 }]);
        },
        choose: (_model, _prompt, _count, signal) => {
          chooseSignal = signal;
          return 1;
        },
        act: (_action, _choice, signal) => {
          actSignal = signal;
          acted += 1;
        },
      }),
    });
    expect(result.state).toBe("done");
    expect(readSignal).toBe(controller.signal);
    expect(decideSignal).toBe(controller.signal);
    expect(chooseSignal).toBe(controller.signal);
    expect(actSignal).toBe(controller.signal);
  });

  it("hands back a risky choice even without check_done or the usual order", async () => {
    for (const nodes of [
      [button("Buy now")],
      [button("Continue", 100, { resourceId: `${APP}:id/delete_account` })],
    ]) {
      const result = await runFlow({
        flow: flow(
          nodeOf("all", [
            leaf("read", "read_screen"),
            leaf("list", "list_choices"),
            leaf("chat", "chat_model"),
            leaf("act", "act"),
          ]),
        ),
        goal: "Do it",
        host: hostOf({
          read: () => readResult(nodes),
          choose: () => 1,
          act: () => {
            throw new Error("must not act");
          },
        }),
      });
      expect(result.state).toBe("risky");
      expect(result.choice?.action.kind).toBe("tap");
      expect(result.answer).toBe(1);
    }
  });

  it("enforces the limits outside the flow: 30 actions, 5 minutes, 200 model calls", async () => {
    expect(MAX_RUN_ACTIONS).toBe(30);
    expect(MAX_RUN_MODEL_CALLS).toBe(200);

    let step = 0;
    const capped = await runFlow({
      flow: flow(
        nodeOf(
          "rounds",
          [
            leaf("read", "read_screen"),
            leaf("done", "check_done"),
            leaf("list", "list_choices"),
            leaf("chat", "chat_model"),
            leaf("act", "act"),
          ],
          { max_steps: 30 },
          "repeat",
        ),
      ),
      goal: "Keep going",
      isDone: () => false,
      host: hostOf({
        read: () => readResult([button(`Step ${step}`)]),
        choose: () => 1,
        act: () => {
          step += 1;
        },
      }),
    });
    expect(capped.state).toBe("max_steps");
    expect(capped.steps).toHaveLength(30);

    let time = 0;
    const timedOut = await runFlow({
      flow: flow(nodeOf("rounds", [leaf("read", "read_screen"), leaf("done", "check_done")], undefined, "repeat")),
      goal: "Wait",
      isDone: () => false,
      now: () => {
        time += 60_000;
        return time;
      },
      host: hostOf({ read: () => readResult([button("Open")]) }),
      onEvent: () => undefined,
    });
    expect(timedOut.state).toBe("error");
    expect(timedOut.message).toContain("5 minutes");

    let modelCalls = 0;
    const callCapped = await runFlow({
      flow: flow(
        nodeOf(
          "rounds",
          [leaf("read", "read_screen"), leaf("list", "list_choices"), leaf("chat", "chat_model")],
          undefined,
          "repeat",
        ),
      ),
      goal: "Ask forever",
      host: hostOf({
        read: () => readResult([button("Open")]),
        choose: () => {
          modelCalls += 1;
          return 1;
        },
      }),
    });
    expect(callCapped.state).toBe("error");
    expect(callCapped.message).toContain("200");
    expect(modelCalls).toBe(200);
  });

  it("refuses a flow that checkFlow rejects, with its messages", async () => {
    const result = await runFlow({
      flow: flow(leaf("bad", "chat_model")),
      goal: "Open",
      host: hostOf({ read: () => readResult([]) }),
    });
    expect(result.state).toBe("error");
    expect(result.message).toContain("Needs");
    expect(result.steps).toEqual([]);
  });

  it("keeps only real password contents secret, not a labels menu item", async () => {
    const events: Recording["events"] = [];
    const result = await runFlow({
      flow: flow(nodeOf("all", [leaf("read", "read_screen"), leaf("list", "list_choices")])),
      goal: "Open",
      host: hostOf({
        read: () =>
          readResult([
            uiNode("Passwords & accounts", 100, { clickable: false, className: "android.widget.TextView" }),
            button("Passwords & accounts", 200),
            uiNode("PASSWORD-SECRET", 300, {
              className: EDIT,
              description: "Enter code",
              password: true,
              clickable: true,
            }),
          ]),
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("done");
    const readEvent = events.find((event) => event.piece === "read_screen");
    expect(readEvent?.data).toMatchObject({ texts: ["Passwords & accounts"] });
    const listEvent = events.find((event) => event.piece === "list_choices");
    expect(listEvent?.data).toMatchObject({
      choices: expect.arrayContaining([
        { number: 1, text: "tap Passwords & accounts (Button)", x: 500, y: 240 },
      ]),
    });
    expect(JSON.stringify(events)).not.toContain("PASSWORD-SECRET");
  });

  it("catches errors thrown by onEvent and keeps the run", async () => {
    const result = await runFlow({
      flow: flow(
        nodeOf("all", [leaf("read", "read_screen"), leaf("done", "check_done")]),
      ),
      goal: "Open",
      doneWhen: { text: "Finished" },
      host: hostOf({ read: () => readResult([button("Finished")]) }),
      onEvent: () => {
        throw new Error("listener broke");
      },
    });
    expect(result.state).toBe("done");
    expect(result.droppedEvents).toBe(0);
  });

  it("clamps long action text, rounds coordinates and counts zero dropped events", async () => {
    const choice: PickerChoice = {
      number: 1,
      text: "x".repeat(1500),
      action: {
        kind: "tap",
        target: {
          label: "Open",
          className: BUTTON,
          resourceId: "",
          packageName: APP,
          center: { x: 500.5, y: 140.5 },
          checked: undefined,
        },
      },
    };
    const state = initialState();
    state.nodes = [button("Open")];
    state.choices = [choice];
    state.selection = { choice, answer: 1 };
    const context: PieceContext = {
      node: leaf("act", "act"),
      state,
      options: { goal: "Open", values: {} },
      host: hostOf({ read: () => readResult([button("Open")]) }),
      runNode: async () => ({ kind: "worked" }),
      actChoice: async () => ({ kind: "worked" }),
      takeModelCall: () => undefined,
      now: () => 0,
    };
    const piece = await runAct(context);
    expect(piece.event).not.toBeNull();
    const event = piece.event;
    if (event === null) throw new Error("no event");
    const parsed = flowEventSchema.parse({
      round: 1,
      node: "act",
      at_ms: 0,
      took_ms: 0,
      status: event.status,
      piece: "act",
      data: event.data,
    });
    expect(parsed.piece).toBe("act");
    if (parsed.piece !== "act") throw new Error("wrong piece");
    expect(parsed.data.x).toBe(501);
    expect(parsed.data.y).toBe(141);
    expect(parsed.data.text).toHaveLength(1000);
  });

  it("forgets screen, choices and selection after a successful act", async () => {
    const slipped: Flow = flow(
      nodeOf("all", [
        leaf("read", "read_screen"),
        leaf("list", "list_choices"),
        leaf("chat", "chat_model"),
        leaf("act", "act"),
        leaf("act-again", "act"),
      ]),
      "slipped-flow",
    );
    let acts = 0;
    const engine = new FlowEngine(
      slipped,
      {
        flow: slipped,
        goal: "Open",
        host: hostOf({
          read: () => readResult([button("Open")]),
          choose: () => 1,
          act: () => {
            acts += 1;
          },
        }),
      },
      undefined,
    );
    const result = await engine.run();
    expect(acts).toBe(1);
    expect(result.steps).toEqual(["tap Open (Button)"]);
    expect(result.state).toBe("error");
    expect(result.message).toBe("No choice was made before acting.");
  });
});

describe("flow recording and privacy", () => {
  it("records a whole made-up run that passes checkRecording", async () => {
    let changed = false;
    let time = 0;
    const recorder = new FlowRecorder({
      flow: smallModelsFirstFlow,
      task: { goal: "Open", done_when: { text: "Finished" } },
      device: { name: "Emulator", width: 1080, height: 2400 },
      recorded: "2026-12-28T10:00:00Z",
    });
    const result = await runFlow({
      flow: smallModelsFirstFlow,
      goal: "Open",
      doneWhen: { text: "Finished" },
      now: () => time,
      onEvent: recorder.onEvent,
      host: hostOf({
        read: () => {
          time += 10;
          return changed
            ? readResult([button("Finished")], { picture: "02.jpg", reads: 2, changed: true })
            : readResult(
                [
                  button("Open", 100),
                  button("Second", 200),
                  button("Third", 300),
                  button("Fourth", 400),
                  button("Fifth", 500),
                  button("Sixth", 600),
                ],
                { picture: "01.jpg", reads: 1, changed: true },
              );
        },
        decide: () => {
          time += 5;
          return decision(1, [
            { number: 1, probability: 0.45678 },
            { number: 2, probability: 0.3 },
            { number: 3, probability: 0.2 },
            { number: 4, probability: 0.04 },
            { number: 5, probability: 0.003 },
            { number: 6, probability: 0.0002 },
          ]);
        },
        choose: () => {
          time += 5;
          return 1;
        },
        act: () => {
          time += 20;
          changed = true;
        },
      }),
    });
    expect(result.state).toBe("done");
    expect(result.steps).toEqual(["tap Open (Button)"]);
    expect(result.droppedEvents).toBe(0);
    expect(recorder.droppedEvents).toBe(0);
    const recording = recorder.recording(result);
    const checked = checkRecording(recording);
    expect(checked.ok ? [] : checked.problems).toEqual([]);
    expect(recording.result).toMatchObject({ state: "done", steps: 1 });
    expect(recording.events.map((event) => event.piece)).not.toContain("repeat");
    expect(recording.events.map((event) => event.piece)).not.toContain("first_that_works");
    expect(recording.events.map((event) => event.piece)).not.toContain("all_in_order");
    const listEvent = recording.events.find((event) => event.piece === "list_choices");
    expect(listEvent?.data).toMatchObject({
      choices: expect.arrayContaining([{ number: 1, text: "tap Open (Button)", x: 500, y: 140 }]),
      left_out: expect.arrayContaining([{ text: "done", why: "code_checks_done" }]),
    });
    const decisionEvent = recording.events.find((event) => event.piece === "decision_model");
    expect(decisionEvent?.data).toMatchObject({
      top: [
        { number: 1, probability: 0.457 },
        { number: 2, probability: 0.3 },
        { number: 3, probability: 0.2 },
        { number: 4, probability: 0.04 },
        { number: 5, probability: 0.003 },
      ],
    });
  });

  it("keeps typed values out of every event", async () => {
    const events: Recording["events"] = [];
    const secret = "HUNTER2-VERY-SECRET";
    const passwordSecret = "PASSWORD-SECRET-9";
    let changed = false;
    const result = await runFlow({
      flow: smallFlowWithDone(),
      goal: "Fill in the form",
      values: { code: secret },
      isDone: () => changed,
      host: hostOf({
        read: () =>
          readResult([
            field("Email"),
            uiNode("", 300, {
              className: EDIT,
              description: "Enter code",
              password: true,
              text: passwordSecret,
              bounds: { left: 50, top: 300, right: 950, bottom: 420 },
            }),
            uiNode(secret, 500, { clickable: false, className: "android.widget.TextView" }),
          ]),
        choose: () => 1,
        act: () => {
          changed = true;
        },
      }),
      onEvent: (event) => {
        events.push(event);
      },
    });
    expect(result.state).toBe("done");
    expect(result.steps).toEqual(["type code into Email"]);
    const text = JSON.stringify(events);
    expect(text).not.toContain(secret);
    expect(text).not.toContain(passwordSecret);
    expect(text).toContain("[hidden]");
  });

  it("redacts the recording goal, done_when and error message but not the run result", async () => {
    const secret = "Ada-Lovelace-42";
    let time = 0;
    const flowWithHandBack = flow(
      nodeOf(
        "goal",
        [
          nodeOf("all", [
            leaf("read", "read_screen"),
            leaf("list", "list_choices"),
            leaf("chat", "chat_model"),
            leaf("act", "act"),
          ]),
          leaf("agent", "hand_back"),
        ],
        undefined,
        "first_that_works",
      ),
      "secret-flow",
    );
    const recorder = new FlowRecorder({
      flow: flowWithHandBack,
      task: { goal: `Type ${secret} into the email`, done_when: { text: `Field with ${secret.toUpperCase()}` } },
      device: { name: "Emulator", width: 1080, height: 2400 },
      recorded: "2026-12-28T10:00:00Z",
      values: { email: secret },
    });
    const result = await runFlow({
      flow: flowWithHandBack,
      goal: `Type ${secret} into the email`,
      doneWhen: { text: `Field with ${secret.toUpperCase()}` },
      values: { email: secret },
      now: () => time,
      onEvent: recorder.onEvent,
      host: hostOf({
        read: () => {
          time += 5;
          return readResult([field("Email")]);
        },
        choose: () => 1,
        act: () => {
          time += 5;
          throw new Error(`adb failed while typing ${secret.toUpperCase()}`);
        },
      }),
    });
    expect(result.state).toBe("error");
    expect(result.message).toContain(secret.toUpperCase());
    expect(result.droppedEvents).toBe(0);
    expect(recorder.droppedEvents).toBe(0);
    const recording = recorder.recording(result);
    const checked = checkRecording(recording);
    expect(checked.ok ? [] : checked.problems).toEqual([]);
    expect(recording.task.goal).toContain("[hidden]");
    expect(recording.task.done_when?.text).toContain("[hidden]");
    expect(recording.result.message).toContain("[hidden]");
    expect(JSON.stringify(recording).toLowerCase()).not.toContain(secret.toLowerCase());
  });
});

function smallFlowWithDone(): Flow {
  return flow(
    nodeOf(
      "goal",
      [
        nodeOf(
          "rounds",
          [
            leaf("read", "read_screen"),
            leaf("done", "check_done"),
            leaf("list", "list_choices"),
            leaf("chat", "chat_model"),
            leaf("act", "act"),
          ],
          undefined,
          "repeat",
        ),
        leaf("agent", "hand_back"),
      ],
      undefined,
      "first_that_works",
    ),
  );
}
