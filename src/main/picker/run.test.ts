import { describe, expect, it } from "vitest";
import type { Flow } from "../../shared/flows/format.js";
import type { UiNode } from "../ui-tree.js";
import { runFlow, type FlowHost } from "../flows/run.js";
import { buildChoices, choiceKey, type PickerAction, type PickerChoice } from "./choices.js";
import {
  isRiskyChoice,
  screenKey,
  type PickRequest,
  type PickerRunOptions,
  type PickerRunResult,
  type PickerStopReason,
} from "./run.js";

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

function stubTarget(label: string): Extract<PickerAction, { kind: "tap" | "type" }>["target"] {
  return {
    label,
    className: "",
    resourceId: "",
    packageName: APP,
    center: { x: 0, y: 0 },
    checked: undefined,
  };
}

function actionForText(text: string): PickerAction {
  if (text === "scroll down") return { kind: "scroll", direction: "down" };
  if (text === "scroll up") return { kind: "scroll", direction: "up" };
  if (text === "back") return { kind: "back" };
  if (text === "done") return { kind: "done" };
  if (text === "stuck") return { kind: "stuck" };
  if (text.startsWith("type ")) {
    const match = /^type (.+?) into (.+)$/u.exec(text);
    const key = match?.[1] ?? "";
    const label = match?.[2] ?? "";
    return { kind: "type", key, value: "", target: stubTarget(label) };
  }
  if (text.startsWith("tap ")) {
    const rest = text.slice(4).replace(/ \([^()]*\)$/u, "");
    const colon = rest.indexOf(": ");
    const label = colon >= 0 ? rest.slice(0, colon) : rest;
    return { kind: "tap", target: stubTarget(label) };
  }
  return { kind: "stuck" };
}

function parseChoicesFromPrompt(prompt: string): PickerChoice[] {
  const header = "Numbered choices:\n";
  const start = prompt.indexOf(header);
  if (start < 0) return [];
  const end = prompt.indexOf("\nEND SCREEN TEXT", start);
  const block = prompt.slice(start + header.length, end < 0 ? undefined : end);
  const choices: PickerChoice[] = [];
  for (const line of block.split("\n")) {
    const match = /^(\d+)\. (.*)$/u.exec(line);
    if (match === null) continue;
    const number = Number(match[1]);
    const choiceText = match[2] ?? "";
    choices.push({ number, text: choiceText, action: actionForText(choiceText) });
  }
  return choices;
}

function pickerFlow(maxSteps: number): Flow {
  return {
    format: 1,
    id: "picker-test",
    title: "Picker test",
    root: {
      id: "goal",
      piece: "first_that_works",
      title: "Reach the goal",
      children: [
        {
          id: "small-models",
          piece: "repeat",
          title: "Small models",
          settings: { max_steps: maxSteps },
          children: [
            {
              id: "read",
              piece: "read_screen",
              title: "Read the screen",
              settings: { wait_for_page: true },
            },
            {
              id: "done",
              piece: "check_done",
              title: "Goal met?",
            },
            {
              id: "list",
              piece: "list_choices",
              title: "List choices",
            },
            {
              id: "pick",
              piece: "first_that_works",
              title: "Pick one",
              children: [
                {
                  id: "pick_chat",
                  piece: "chat_model",
                  title: "Model",
                  settings: { model: "Qwen3.5-4B" },
                },
              ],
            },
            {
              id: "act",
              piece: "act",
              title: "Do it",
            },
          ],
        },
        {
          id: "agent",
          piece: "hand_back",
          title: "Hand back to the agent",
        },
      ],
    },
  };
}

/** Turns the old pick function into a chat_model host and runs the picker flow. */
async function runPicker(options: PickerRunOptions): Promise<PickerRunResult> {
  const steps: string[] = [];
  const host: FlowHost = {
    read: async () => ({ nodes: await options.read(), reads: 1, changed: false }),
    act: async (action, choice) => {
      await options.act(action, choice);
      steps.push(choice.text);
    },
    decide: () => undefined,
    choose: async (_model, prompt) => {
      const request: PickRequest = {
        goal: options.goal,
        steps: steps.slice(-5),
        choices: parseChoicesFromPrompt(prompt),
        prompt,
      };
      return options.pick(request);
    },
  };
  const result = await runFlow({
    flow: pickerFlow(options.maxSteps ?? 12),
    goal: options.goal,
    isDone: options.isDone,
    host,
    ...(options.values === undefined ? {} : { values: options.values }),
    ...(options.wantedSwitch === undefined ? {} : { wantedSwitch: options.wantedSwitch }),
  });
  const stopped: PickerStopReason = result.state === "cancelled" ? "error" : result.state;
  return {
    stopped,
    steps: result.steps,
    ...(result.choice === undefined ? {} : { choice: result.choice }),
    ...(result.answer === undefined ? {} : { answer: result.answer }),
    ...(result.message === undefined ? {} : { message: result.message }),
  };
}

describe("runPicker", () => {
  it("changes only the switch that was asked for, and only when it is in the wrong state", async () => {
    const run = async (checked: boolean, wantedSwitch?: { text: string; checked: boolean }) => {
      let on = checked;
      let acts = 0;
      const result = await runPicker({
        goal: "Turn on dark theme",
        read: () => [button("Dark theme", 100, { className: "android.widget.Switch", checked: on })],
        act: () => {
          acts += 1;
          on = !on;
        },
        pick: (request) => numberFor(request, "tap:Dark theme"),
        isDone: () => acts > 0,
        ...(wantedSwitch === undefined ? {} : { wantedSwitch }),
      });
      return { stopped: result.stopped, acts };
    };
    expect(await run(false, { text: "dark theme", checked: true })).toEqual({ stopped: "done", acts: 1 });
    expect(await run(true, { text: "Dark theme", checked: true })).toEqual({ stopped: "invalid_answer", acts: 0 });
    expect(await run(false, { text: "Wi-Fi", checked: true })).toEqual({ stopped: "invalid_answer", acts: 0 });
    expect(await run(false)).toEqual({ stopped: "invalid_answer", acts: 0 });
  });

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

  it("never offers done, because the caller checks that itself", async () => {
    const seen: string[] = [];
    const result = await runPicker({
      goal: "Open it",
      read: () => [button("Open")],
      act: () => undefined,
      pick: (request) => {
        seen.push(...request.choices.map((choice) => `${choice.number} ${choice.text}`), request.prompt);
        return numberFor(request, "stuck");
      },
      isDone: () => false,
    });
    expect(result.stopped).toBe("stuck");
    expect(seen.join("\n")).not.toMatch(/\bdone\b/u);
    expect(seen.slice(0, 4)).toEqual(["1 tap Open (Button)", "2 scroll down", "3 scroll up", "4 stuck"]);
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

  it("lets a named switch pass the broad word list, but not the strict checks", () => {
    const pickOf = (label: string) => {
      const nodes = [button(label, 100, { className: "android.widget.Switch", checked: false })];
      const choice = buildChoices(nodes)[0];
      if (choice === undefined) throw new Error("no choice");
      return [isRiskyChoice(choice, nodes), isRiskyChoice(choice, nodes, { text: label, checked: true })];
    };
    expect(pickOf("Use 24-hour format")).toEqual([true, false]);
    expect(pickOf("Delete account")).toEqual([true, true]);
  });

  it("never tries the same thing twice on a screen where it led nowhere", async () => {
    let acted = 0;
    const result = await runPicker({
      goal: "Open",
      read: () => [button("Next")],
      act: () => {
        acted += 1;
      },
      pick: (request) => numberFor(request, "tap:Next") ?? numberFor(request, "stuck"),
      isDone: () => false,
    });
    expect(result.stopped).toBe("stuck");
    expect(acted).toBe(1);
  });

  it("stops when a screen keeps coming back", async () => {
    const labels = ["A", "B", "C", "D", "E", "F"];
    const result = await runPicker({
      goal: "Open",
      read: () => labels.map((label, index) => button(label, 100 + index * 100)),
      act: () => undefined,
      pick: () => 1,
      isDone: () => false,
    });
    expect(result.stopped).toBe("same_screen");
    expect(result.steps).toHaveLength(4);
  });

  it("scrolls down before it gives up, and offers back only after opening something", async () => {
    const offers: string[][] = [];
    const result = await runPicker({
      goal: "Open",
      read: () => [button("Next"), node("", 0, { scrollable: true, clickable: false, className: "android.widget.ScrollView" })],
      act: () => undefined,
      pick: (request) => {
        offers.push(request.choices.map((choice) => choiceKey(choice)));
        return numberFor(request, offers.length === 2 ? "tap:Next" : "stuck");
      },
      isDone: () => false,
    });
    expect(result.steps).toEqual(["scroll down", "tap Next (Button)"]);
    expect(result.stopped).toBe("stuck");
    expect(offers.map((offer) => offer.includes("back"))).toEqual([false, false, true]);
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
