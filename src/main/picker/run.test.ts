import { describe, expect, it } from "vitest";
import type { UiNode } from "../ui-tree.js";
import { choiceKey, type PickerAction } from "./choices.js";
import { isRiskyChoice, runPicker, screenKey, type PickRequest } from "./run.js";

const APP = "com.example.app";

function node(text: string, top: number, more: Partial<UiNode> = {}): UiNode {
  return {
    text,
    description: "",
    resourceId: "",
    className: "android.widget.Button",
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
  return node(label, top, more);
}

function text(label: string, top = 100): UiNode {
  return node(label, top, { clickable: false, className: "android.widget.TextView" });
}

function numberFor(request: PickRequest, key: string): number | undefined {
  return request.choices.find((choice) => choiceKey(choice) === key)?.number;
}

describe("runPicker", () => {
  it("stops with done at the start without asking the model", async () => {
    let picked = 0;
    const result = await runPicker({
      goal: "It is already done",
      read: () => [button("Open")],
      act: () => undefined,
      pick: () => {
        picked += 1;
        return 1;
      },
      isDone: () => true,
    });
    expect(result).toEqual({ stopped: "done", steps: [] });
    expect(picked).toBe(0);
  });

  it("asks isDone after every action and stops with done without asking the model again", async () => {
    let changed = false;
    let picked = 0;
    let doneChecks = 0;
    const actions: PickerAction[] = [];
    const result = await runPicker({
      goal: "Open it",
      read: () => (changed ? [button("Finished")] : [button("Open")]),
      act: (action) => {
        actions.push(action);
        changed = true;
      },
      pick: (request) => {
        picked += 1;
        return numberFor(request, "tap:Open");
      },
      isDone: (nodes) => {
        doneChecks += 1;
        return changed && nodes.some((node) => node.text === "Finished");
      },
    });
    expect(result.stopped).toBe("done");
    expect(result.steps).toEqual(["tap Open (Button)"]);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ kind: "tap", target: { label: "Open", center: { x: 500, y: 140 } } });
    expect(picked).toBe(1);
    expect(doneChecks).toBe(2);
  });

  it("checks isDone after the 12th step before max_steps", async () => {
    let step = 0;
    let picked = 0;
    const result = await runPicker({
      goal: "Keep going",
      read: () => [button(`Step ${step}`)],
      act: () => {
        step += 1;
      },
      pick: (request) => {
        picked += 1;
        return request.choices.find((choice) => choice.action.kind === "tap")?.number;
      },
      isDone: (nodes) => nodes.some((node) => node.text === "Step 12"),
    });
    expect(result.stopped).toBe("done");
    expect(result.steps).toHaveLength(12);
    expect(picked).toBe(12);
  });

  it("stops when the model picks done but the caller check says not done", async () => {
    let acted = 0;
    const result = await runPicker({
      goal: "Finish",
      read: () => [button("Open")],
      act: () => {
        acted += 1;
      },
      pick: (request) => numberFor(request, "done"),
      isDone: () => false,
    });
    expect(result.stopped).toBe("not_done");
    expect(result.steps).toEqual([]);
    expect(result.choice?.action.kind).toBe("done");
    expect(acted).toBe(0);
  });

  it("stops when the model says stuck", async () => {
    let acted = 0;
    const result = await runPicker({
      goal: "Finish",
      read: () => [button("Open")],
      act: () => {
        acted += 1;
      },
      pick: (request) => numberFor(request, "stuck"),
      isDone: () => false,
    });
    expect(result.stopped).toBe("stuck");
    expect(result.choice?.action.kind).toBe("stuck");
    expect(acted).toBe(0);
  });

  it("stops after two invalid answers, even when they differ", async () => {
    let attempts = 0;
    let acted = 0;
    const result = await runPicker({
      goal: "Finish",
      read: () => [button("Open")],
      act: () => {
        acted += 1;
      },
      pick: () => {
        attempts += 1;
        return attempts === 1 ? undefined : 99;
      },
      isDone: () => false,
    });
    expect(result.stopped).toBe("invalid_answer");
    expect(attempts).toBe(2);
    expect(result.steps).toEqual([]);
    expect(acted).toBe(0);
  });

  it("keeps going after one invalid answer", async () => {
    let attempts = 0;
    const result = await runPicker({
      goal: "Finish",
      read: () => [button("Open")],
      act: () => undefined,
      pick: (request) => {
        attempts += 1;
        if (attempts === 1) return undefined;
        return numberFor(request, "stuck");
      },
      isDone: () => false,
    });
    expect(result.stopped).toBe("stuck");
    expect(attempts).toBe(2);
  });

  it("stops when the same screen comes back twice after acting", async () => {
    let acted = 0;
    const result = await runPicker({
      goal: "Open",
      read: () => [button("Next")],
      act: () => {
        acted += 1;
      },
      pick: (request) => numberFor(request, "tap:Next"),
      isDone: () => false,
    });
    expect(result.stopped).toBe("same_screen");
    expect(acted).toBe(2);
    expect(result.steps).toHaveLength(2);
  });

  it("stops after 12 steps and only shows the last five steps in the prompt", async () => {
    let step = 0;
    const requests: PickRequest[] = [];
    const result = await runPicker({
      goal: "Keep going",
      read: () => [button(`Step ${step}`)],
      act: () => {
        step += 1;
      },
      pick: (request) => {
        requests.push(request);
        return request.choices.find((choice) => choice.action.kind === "tap")?.number;
      },
      isDone: () => false,
    });
    expect(result.stopped).toBe("max_steps");
    expect(result.steps).toHaveLength(12);
    expect(requests).toHaveLength(12);
    expect(requests[6]?.steps).toEqual([
      "tap Step 1 (Button)",
      "tap Step 2 (Button)",
      "tap Step 3 (Button)",
      "tap Step 4 (Button)",
      "tap Step 5 (Button)",
    ]);
    expect(requests[6]?.prompt).not.toContain("tap Step 0");
    expect(requests[6]?.prompt).toContain("tap Step 5");
  });

  it("never acts on a risky label, id or context and hands the choice back", async () => {
    const cases: readonly UiNode[][] = [
      [button("Buy now")],
      [button("Continue", 100, { resourceId: `${APP}:id/delete_account` })],
      [button("Payer maintenant")],
      [text("Delete your account permanently?"), button("Continue", 300)],
    ];
    for (const nodes of cases) {
      let acted = 0;
      const result = await runPicker({
        goal: "Do it",
        read: () => nodes,
        act: () => {
          acted += 1;
        },
        pick: (request) => request.choices.find((choice) => choice.action.kind === "tap" && !choice.text.includes("Accept"))?.number,
        isDone: () => false,
      });
      expect(result.stopped).toBe("risky");
      expect(result.choice?.action.kind).toBe("tap");
      expect(acted).toBe(0);
    }
  });

  it("reports risky choices directly, without acting", () => {
    const risky = {
      number: 1,
      text: "tap Delete (Button)",
      action: {
        kind: "tap" as const,
        target: {
          label: "Delete",
          className: "",
          resourceId: "",
          packageName: APP,
          center: { x: 1, y: 1 },
          checked: undefined,
        },
      },
    };
    const safe = {
      number: 1,
      text: "type name into Email",
      action: {
        kind: "type" as const,
        key: "name",
        value: "Ada",
        target: {
          label: "Email",
          className: "",
          resourceId: `${APP}:id/email`,
          packageName: APP,
          center: { x: 1, y: 1 },
          checked: undefined,
        },
      },
    };
    expect(isRiskyChoice(risky, [])).toBe(true);
    expect(isRiskyChoice(safe, [])).toBe(false);
  });

  it("passes the value only in the action and never in the step or prompt", async () => {
    // The field is typed into once, then the done check ends the run.
    const field = node("", 100, {
      className: "android.widget.EditText",
      description: "Email",
      clickable: true,
      bounds: { left: 50, top: 100, right: 950, bottom: 220 },
    });
    let changed = false;
    const prompts: string[] = [];
    const actions: PickerAction[] = [];
    const result = await runPicker({
      goal: "Fill in the email",
      values: { name: "Ada Lovelace" },
      read: () => (changed ? [button("Finished")] : [field]),
      act: (action) => {
        actions.push(action);
        changed = true;
      },
      pick: (request) => {
        prompts.push(request.prompt);
        return numberFor(request, "type:name:Email");
      },
      isDone: () => changed,
    });
    expect(result.stopped).toBe("done");
    expect(result.steps).toEqual(["type name into Email"]);
    expect(actions[0]).toMatchObject({ kind: "type", key: "name", value: "Ada Lovelace" });
    expect(result.steps.join(" ")).not.toContain("Ada");
    expect(prompts[0] ?? "").not.toContain("Ada");
    expect(prompts[0] ?? "").toContain("type name into Email");
  });

  it("returns an error reason when pick or read fails", async () => {
    const result = await runPicker({
      goal: "Go",
      read: () => [button("Open")],
      act: () => undefined,
      pick: () => {
        throw new Error("server down");
      },
      isDone: () => false,
    });
    expect(result).toMatchObject({ stopped: "error", message: "server down" });
  });

  it("makes a stable screen key", () => {
    const first = screenKey([button("Open")]);
    const second = screenKey([button("Open")]);
    const third = screenKey([button("Close")]);
    expect(first).toBe(second);
    expect(first).not.toBe(third);
  });
});
