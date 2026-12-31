import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { flowNodes, type Flow } from "./format.js";
import { checkRecording, type FlowEvent, type Recording } from "./recording.js";
import {
  ALWAYS_ON,
  activeEventIndexAt,
  autoTreeView,
  buildRounds,
  capitalize,
  centerTreeOnNode,
  cleanActionText,
  compareRuns,
  defaultComparePair,
  defaultComparePairFromSummaries,
  describeEvent,
  describeRoundStory,
  doneWhenNeed,
  eventIsOldPage,
  eventPicture,
  eventStatus,
  eventStatusWord,
  findEventForNode,
  firstDifference,
  fitTreeView,
  flowPath,
  formatDuration,
  formatEventLiveValue,
  formatPercent,
  formatRunDate,
  formatSeconds,
  formatShare,
  jumpToNode,
  keepTreeNodeVisible,
  layoutFlowTree,
  layoutTimeline,
  nodeViewStates,
  phoneMarkers,
  pictureNamesOf,
  pieceColor,
  pieceKind,
  playbackTimeAt,
  playDelayMs,
  resolveComparePair,
  roundCount,
  roundPicture,
  runStats,
  scrollOffsetToShow,
  settingLabel,
  stepEventIndex,
  stepRunIndex,
  timelineScale,
  timelineTracks,
  timingNote,
  whyText,
  zoomFactor,
} from "./viewer.js";

function readExample(name: string): Recording {
  const path = fileURLToPath(new URL(`../../../resources/flow-examples/${name}/run.json`, import.meta.url));
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  const checked = checkRecording(parsed);
  if (!checked.ok) throw new Error(checked.problems[0]?.message ?? "Invalid example");
  return checked.recording;
}

const customFlow: Flow = {
  format: 1,
  id: "custom-flow",
  title: "Custom flow",
  root: {
    id: "root",
    piece: "all_in_order",
    title: "All steps",
    children: [
      { id: "first", piece: "read_screen", title: "Look" },
      { id: "choose", piece: "list_choices", title: "Options" },
      { id: "pick", piece: "first_that_works", title: "Choose one", children: [
        { id: "fast", piece: "decision_model", title: "Fast model", settings: { model: "fast", needs: 0.5 } },
        { id: "slow", piece: "chat_model", title: "Slow model", settings: { model: "slow" } },
      ] },
      { id: "act", piece: "act", title: "Tap it" },
      { id: "done", piece: "hand_back", title: "Hand back" },
    ],
  },
};

function baseEvent(partial: Partial<FlowEvent> & Pick<FlowEvent, "piece" | "node" | "round">): FlowEvent {
  const base = {
    round: partial.round,
    node: partial.node,
    at_ms: partial.at_ms ?? 0,
    took_ms: partial.took_ms ?? 10,
    status: partial.status ?? "ok",
    piece: partial.piece,
    data: partial.data,
  };
  return base as FlowEvent;
}

const readEvent = baseEvent({
  piece: "read_screen",
  node: "first",
  round: 1,
  at_ms: 0,
  data: { picture: "01.jpg", reads: 1, changed: true, texts: ["Settings"] },
});

const listEvent = baseEvent({
  piece: "list_choices",
  node: "choose",
  round: 1,
  at_ms: 10,
  data: { choices: [{ number: 1, text: "tap Settings (LinearLayout)", x: 100, y: 200 }], left_out: [] },
});

const fastEvent = baseEvent({
  piece: "decision_model",
  node: "fast",
  round: 1,
  at_ms: 20,
  status: "unsure",
  data: { model: "fast", needs: 0.5, top: [{ number: 1, probability: 0.4 }], number: 1 },
});

const slowEvent = baseEvent({
  piece: "chat_model",
  node: "slow",
  round: 1,
  at_ms: 30,
  status: "picked",
  data: { model: "slow", number: 1 },
});

const actEvent = baseEvent({
  piece: "act",
  node: "act",
  round: 1,
  at_ms: 40,
  data: { kind: "tap", text: "tap Settings (LinearLayout)", x: 100, y: 200 },
});

const customRun: Recording = {
  format: 1,
  id: "custom-run",
  flow: customFlow,
  task: { goal: "Open settings" },
  device: { name: "Phone", width: 1000, height: 2000 },
  recorded: "2026-12-28T10:00:00Z",
  result: { state: "done", steps: 4, took_ms: 100 },
  events: [readEvent, listEvent, fastEvent, slowEvent, actEvent],
};

describe("viewer text helpers", () => {
  it("cleans Android class names and checked states", () => {
    expect(cleanActionText("tap Settings (LinearLayout)")).toBe("Tap Settings");
    expect(cleanActionText("tap  Wi-Fi (Switch, unchecked)")).toBe("Tap Wi-Fi (off)");
    expect(cleanActionText("toggle Bluetooth (Switch, checked)")).toBe("Toggle Bluetooth (on)");
    expect(cleanActionText("scroll down")).toBe("Scroll down");
    expect(cleanActionText("100% (done)")).toBe("100% (done)");
  });

  it("writes reasons, settings, durations and percentages in plain words", () => {
    expect(whyText("tried_before")).toBe("Tried before in this run.");
    expect(whyText("some_new_reason")).toBe("some new reason");
    expect(settingLabel("Fast model", "needs", 0.5)).toBe("Fast model must be 50% sure");
    expect(settingLabel("Loop", "max_steps", 1)).toBe("At most 1 step");
    expect(settingLabel("Read", "wait_for_page", false)).toBe("Waits for the page: off");
    expect(settingLabel("Other", "some_key", 3)).toBe("some key: 3");
    expect(formatDuration(500)).toBe("500 ms");
    expect(formatDuration(1500)).toBe("1.5 s");
    expect(formatSeconds(1234)).toBe("1.23 s");
    expect(formatPercent(0.494)).toBe("49.4%");
    expect(formatPercent(0.5)).toBe("50%");
    expect(formatShare(25, 100)).toBe("25%");
    expect(formatShare(1, 0)).toBe("0%");
    expect(formatRunDate(new Date(2026, 11, 28, 0, 38).toISOString())).toBe("2026-12-28");
    expect(formatRunDate(new Date(2026, 0, 1, 23, 59).toISOString())).toBe("2026-01-01");
    expect(formatRunDate("2026-12-28")).toBe("2026-12-28");
    expect(formatRunDate("not a date")).toBe("not a date");
  });

  it("gives every piece a colour token and kind", () => {
    expect(pieceKind("read_screen")).toBe("look");
    expect(pieceKind("act")).toBe("do");
    expect(pieceKind("unknown_piece")).toBe("unknown");
    expect(pieceColor("read_screen")).toMatch(/^var\(--/);
    expect(pieceColor("unknown_piece")).toBe("var(--muted)");
    expect(ALWAYS_ON).toEqual(["Pause", "Permissions", "Risk check", "Visible cursor", "Log"]);
  });

  it("formats live values, statuses and flow paths without fixed node names", () => {
    expect(capitalize("done")).toBe("Done");
    expect(capitalize("")).toBe("");
    expect(eventPicture(readEvent)).toBe("01.jpg");
    expect(eventPicture(listEvent)).toBeUndefined();
    expect(eventStatus(fastEvent)).toEqual({ text: "Unsure", tone: "warn" });
    expect(eventStatus(slowEvent)).toEqual({ text: "Picked", tone: "good" });
    expect(eventStatusWord(fastEvent)).toBe("unsure");
    expect(formatEventLiveValue(readEvent)).toBe("10 ms");
    expect(formatEventLiveValue(listEvent)).toBe("1 choice, 0 left out");
    expect(formatEventLiveValue(fastEvent)).toBe("40% sure, needs 50%");
    expect(formatEventLiveValue(slowEvent)).toBe("picked #1");
    expect(formatEventLiveValue(actEvent)).toBe("tap · 10 ms");
    expect(flowPath(customFlow, "fast").map((node) => node.id)).toEqual(["root", "pick", "fast"]);
    expect(flowPath(customFlow, "missing")).toEqual([]);
    expect(roundCount(customRun)).toBe(1);
    expect(timelineScale(1000, 501, 0)).toBeCloseTo(0.5);
  });
});

describe("rounds and timing", () => {
  it("groups events by round with start, end, pictures and old-page flags", () => {
    const oldRead = baseEvent({
      piece: "read_screen",
      node: "first",
      round: 2,
      at_ms: 50,
      data: { picture: "02.jpg", reads: 2, changed: false, texts: [] },
    });
    const run: Recording = {
      ...customRun,
      result: { state: "stuck", steps: 4, took_ms: 100 },
      events: [...customRun.events, oldRead],
    };
    const rounds = buildRounds(run);
    expect(rounds.map((round) => round.round)).toEqual([1, 2]);
    const firstRound = rounds[0];
    const secondRound = rounds[1];
    if (firstRound === undefined || secondRound === undefined) return;
    expect(firstRound.start).toBe(0);
    expect(firstRound.end).toBe(50);
    expect(secondRound.end).toBe(100);
    expect(secondRound.oldPage).toBe(true);
    expect(firstRound.oldPage).toBe(false);
    expect(roundPicture(firstRound)).toEqual({ picture: "01.jpg", index: 0 });
    expect(roundPicture(secondRound)).toEqual({ picture: "02.jpg", index: 5 });
    expect(pictureNamesOf(run)).toEqual(["01.jpg", "02.jpg"]);
    expect(eventIsOldPage(oldRead)).toBe(true);
    expect(eventIsOldPage(readEvent)).toBe(false);
    expect(activeEventIndexAt(run, 0)).toBe(0);
    expect(activeEventIndexAt(run, 25)).toBe(2);
    expect(activeEventIndexAt(run, 100)).toBe(5);
  });

  it("scrolls just enough to show an item inside its own scroll box", () => {
    expect(scrollOffsetToShow(0, 200, 20, 80)).toBe(0);
    expect(scrollOffsetToShow(0, 200, 180, 240)).toBe(48);
    expect(scrollOffsetToShow(0, 200, -30, 30)).toBe(-38);
    expect(scrollOffsetToShow(0, 200, 40, 360)).toBe(0);
    expect(scrollOffsetToShow(0, 200, 220, 500)).toBe(212);
    expect(scrollOffsetToShow(0, 0, 10, 20)).toBe(0);
  });

  it("computes playback, stepping and delay in pure functions", () => {
    expect(playbackTimeAt(100, 50, 2, 1000)).toBe(200);
    expect(playbackTimeAt(900, 500, 1, 1000)).toBe(1000);
    expect(stepEventIndex(0, -1, 5)).toBe(0);
    expect(stepEventIndex(4, 1, 5)).toBe(4);
    expect(stepRunIndex(0, -1, 4)).toBe(3);
    expect(stepRunIndex(3, 1, 4)).toBe(0);
    expect(playDelayMs(400, 2)).toBe(200);
    expect(playDelayMs(5000, 1)).toBe(1400);
    expect(zoomFactor(0)).toBe(1);
    expect(zoomFactor(2)).toBeCloseTo(2.25);
    expect(zoomFactor(99)).toBeCloseTo(1.5 ** 6);
  });
});

describe("generic tree layout and node states", () => {
  it("lays out any flow from left to right with children in order", () => {
    const layout = layoutFlowTree(customFlow);
    expect(layout.rootId).toBe("root");
    expect(layout.nodes).toHaveLength(flowNodes(customFlow).length);
    expect(layout.edges).toHaveLength(flowNodes(customFlow).length - 1);
    const root = layout.byId.get("root");
    const first = layout.byId.get("first");
    const pick = layout.byId.get("pick");
    const fast = layout.byId.get("fast");
    const slow = layout.byId.get("slow");
    expect(root?.x).toBeLessThan(first?.x ?? 0);
    expect(pick?.x).toBeLessThan(fast?.x ?? 0);
    expect(fast?.y).toBeLessThan(slow?.y ?? 0);
    expect(pick?.cy).toBeCloseTo(((fast?.cy ?? 0) + (slow?.cy ?? 0)) / 2);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
    expect(fitTreeView(layout, 800, 600).scale).toBeGreaterThan(0);
    expect(centerTreeOnNode(layout, "fast", 800, 600).scale).toBe(1);
    expect(autoTreeView(layout, "fast", 800, 600).scale).toBeGreaterThan(0);
    const panned = keepTreeNodeVisible(layout, "fast", 800, 600, { scale: 1, tx: -1000, ty: -1000 }, 66);
    const fastNode = layout.byId.get("fast");
    expect(fastNode).toBeDefined();
    if (fastNode === undefined) return;
    expect(panned.tx + fastNode.x).toBeGreaterThanOrEqual(12);
    expect(panned.ty + fastNode.y).toBeGreaterThanOrEqual(12);
    expect(panned.tx + fastNode.x + fastNode.width).toBeLessThanOrEqual(800 - 12);
    expect(panned.ty + fastNode.y + fastNode.height).toBeLessThanOrEqual(600 - 66 - 12);
  });

  it("takes timeline tracks from the run's own flow and marks quiet pieces", () => {
    const quietRun: Recording = {
      ...customRun,
      events: [readEvent, listEvent],
    };
    const tracks = timelineTracks(quietRun);
    expect(tracks.map((track) => track.id)).toEqual(["first", "choose", "fast", "slow", "act", "done"]);
    expect(tracks.find((track) => track.id === "first")?.quiet).toBe(false);
    expect(tracks.find((track) => track.id === "act")?.quiet).toBe(true);
    expect(tracks.every((track) => track.title !== "")).toBe(true);
  });

  it("shows selected, finished, upcoming, quiet and not-needed pieces", () => {
    const starting = nodeViewStates(customRun, 0);
    expect(starting.get("first")?.status).toBe("active");
    expect(starting.get("fast")?.liveText).toBe("Not yet");
    expect(starting.get("done")?.status).toBe("quiet");
    expect(starting.get("done")?.liveText).toBe("Not in this run");

    const finished = nodeViewStates(customRun, 4);
    expect(finished.get("first")?.status).toBe("finished");
    expect(finished.get("fast")?.status).toBe("finished");
    expect(finished.get("slow")?.status).toBe("finished");
    expect(finished.get("act")?.status).toBe("active");
    expect(finished.get("root")?.onPath).toBe(true);

    const fastSure: Recording = {
      ...customRun,
      result: { state: "done", steps: 2, took_ms: 200 },
      events: [
        readEvent,
        listEvent,
        baseEvent({
          piece: "decision_model",
          node: "fast",
          round: 1,
          at_ms: 20,
          status: "picked",
          data: { model: "fast", needs: 0.5, top: [{ number: 1, probability: 0.9 }], number: 1 },
        }),
        actEvent,
        baseEvent({
          piece: "chat_model",
          node: "slow",
          round: 2,
          at_ms: 150,
          status: "picked",
          data: { model: "slow", number: 1 },
        }),
      ],
    };
    expect(nodeViewStates(fastSure, 2).get("slow")?.liveText).toBe("Not needed");
  });

  it("marks old page reads and handles runs without events", () => {
    const oldRun: Recording = {
      ...customRun,
      events: [
        baseEvent({
          piece: "read_screen",
          node: "first",
          round: 1,
          data: { picture: "01.jpg", reads: 1, changed: false, texts: [] },
        }),
      ],
    };
    const states = nodeViewStates(oldRun, 0);
    expect(states.get("first")?.oldPage).toBe(true);
    expect(states.get("first")?.liveText).toMatch(/^Old page/);
    const empty: Recording = { ...customRun, events: [] };
    expect(nodeViewStates(empty, 0).get("first")?.status).toBe("quiet");
  });

  it("derives order piece states from their children and ignores own events", () => {
    const orderFlow: Flow = {
      format: 1,
      id: "order-only",
      title: "Order only",
      root: {
        id: "root",
        piece: "all_in_order",
        title: "All",
        children: [
          { id: "first", piece: "read_screen", title: "Look" },
          { id: "act", piece: "act", title: "Tap it" },
        ],
      },
    };
    const orderRun: Recording = {
      ...customRun,
      flow: orderFlow,
      events: [readEvent],
    };
    const childState = nodeViewStates(orderRun, 0);
    expect(childState.get("root")?.status).toBe("idle");
    expect(childState.get("root")?.onPath).toBe(true);
    expect(childState.get("root")?.liveText).toBe("Round 1 of 1");

    const ownEventRun: Recording = {
      ...orderRun,
      events: [baseEvent({ piece: "all_in_order", node: "root", round: 1, data: {} })],
    };
    const ignored = nodeViewStates(ownEventRun, 0);
    expect(ignored.get("root")?.status).toBe("quiet");
    expect(ignored.get("root")?.liveText).toBe("Not in this run");
  });

  it("jumps from a node to the nearest event of its leaves", () => {
    expect(jumpToNode(customRun, "root", 2)).toBe(0);
    expect(jumpToNode(customRun, "select", 2)).toBeUndefined();
    expect(findEventForNode(customRun, "pick", 0)).toBe(2);
    expect(findEventForNode(customRun, "done", 0)).toBeUndefined();
  });
});

describe("timeline layout", () => {
  it("places bands, ticks, films, blocks and old-page shades", () => {
    const oldRead = baseEvent({
      piece: "read_screen",
      node: "first",
      round: 2,
      at_ms: 50,
      took_ms: 20,
      data: { picture: "02.jpg", reads: 2, changed: false, texts: [] },
    });
    const run: Recording = { ...customRun, events: [...customRun.events, oldRead] };
    const rounds = buildRounds(run);
    const layout = layoutTimeline(run, rounds, 500, 0);
    expect(layout.pxPerMs).toBeCloseTo(499 / 100);
    expect(layout.innerWidth).toBeCloseTo(100 * layout.pxPerMs);
    expect(layout.bands).toHaveLength(2);
    expect(layout.bands[0]?.left).toBe(0);
    expect(layout.bands[1]?.oldPage).toBe(true);
    expect(layout.bands[0]?.fullLabel).toBe("Round 1");
    expect(layout.ticks.some((tick) => tick.major)).toBe(true);
    expect(layout.films.map((film) => film.picture)).toEqual(["01.jpg", "02.jpg"]);
    expect(layout.blocks).toHaveLength(6);
    expect(layout.blocks[0]?.left).toBe(0);
    expect(layout.blocks[5]?.stale).toBe(true);
    expect(layout.shades.some((shade) => shade.stale && shade.left > 0)).toBe(true);
    expect(layout.hasStale).toBe(true);
    const zoomed = layoutTimeline(run, rounds, 500, 2);
    expect(zoomed.pxPerMs).toBeCloseTo(layout.pxPerMs * 2.25);
  });
});

describe("event details, story, markers and compare", () => {
  const example = readExample("battery-percentage");

  it("describes every kind of event from the recording alone", () => {
    const rounds = buildRounds(example);
    const firstRead = rounds[0]?.read?.index ?? 0;
    const readDetails = describeEvent(example, firstRead);
    expect(readDetails.piece).toBe("read_screen");
    expect(readDetails.texts.length).toBeGreaterThan(0);
    expect(readDetails.facts.some((item) => item.label === "Reads")).toBe(true);

    const listIndex = example.events.findIndex((event) => event.piece === "list_choices");
    const listDetails = describeEvent(example, listIndex);
    expect(listDetails.choices.length).toBeGreaterThan(0);
    expect(listDetails.choices[0]?.text).not.toContain("(LinearLayout)");
    expect(listDetails.leftOut.every((item) => !item.reason.includes("_"))).toBe(true);

    const decisionIndex = example.events.findIndex((event) => event.piece === "decision_model");
    const decisionEvent = example.events[decisionIndex];
    const decisionDetails = describeEvent(example, decisionIndex);
    expect(decisionDetails.decision?.model).toBe(
      decisionEvent?.piece === "decision_model" ? decisionEvent.data.model : "",
    );
    expect(decisionDetails.decision?.top.length).toBeGreaterThan(0);
    expect(decisionDetails.decision?.summary).toContain("%");

    const chatIndex = example.events.findIndex((event) => event.piece === "chat_model");
    expect(chatIndex).toBeGreaterThanOrEqual(0);
    const chatDetails = describeEvent(example, chatIndex);
    expect(chatDetails.picked?.picked).toBe(true);
    expect(chatDetails.note).toContain("probability");

    const actIndex = example.events.findIndex((event) => event.piece === "act");
    const actDetails = describeEvent(example, actIndex);
    expect(actDetails.action?.clean).toBeTruthy();
    expect(actDetails.markers.some((marker) => marker.variant === "act")).toBe(true);

    const doneIndex = example.events.findIndex((event) => event.piece === "check_done");
    const doneDetails = describeEvent(example, doneIndex);
    expect(doneDetails.verdict?.met).toBe(false);
    expect(doneDetails.goal?.text.length).toBeGreaterThan(0);
  });

  it("builds the five story sections and old-page warning", () => {
    const story = describeRoundStory(example, 1, 0);
    expect(story?.sections.map((section) => section.id)).toEqual(["seen", "choices", "models", "done", "changed"]);
    expect(story?.sections[0]?.readMeta).toContain("Picture 01.jpg");
    expect(story?.sections[0]?.lines.some((line) => line.includes("Code compares"))).toBe(false);
    expect(story?.sections[0]?.goalCheck).toBeDefined();
    expect(story?.sections[2]?.models.length).toBeGreaterThan(0);
    expect(story?.stale).toBe(false);
    const noWait = readExample("airplane-no-wait");
    const oldRound = buildRounds(noWait).find((round) => round.oldPage);
    expect(oldRound).toBeDefined();
    const wait = describeRoundStory(noWait, oldRound?.round ?? 0, oldRound?.firstIndex ?? 0);
    expect(wait?.stale).toBe(true);
    expect(wait?.sections[0]?.stale).toBe(true);
    const done = wait?.sections.find((section) => section.id === "done");
    expect(done?.action?.wasted).toBe(true);
    expect(done?.lines.some((line) => line.includes("Wasted:"))).toBe(false);
  });

  it("words done_when with on, off or only on the screen", () => {
    expect(doneWhenNeed({ text: "Dark theme", checked: true })).toBe("“Dark theme” needs to be on");
    expect(doneWhenNeed({ text: "Dark theme", checked: false })).toBe("“Dark theme” needs to be off");
    expect(doneWhenNeed({ text: "Dark theme" })).toBe("“Dark theme” needs to be on the screen");

    const doneEvent = baseEvent({
      piece: "check_done",
      node: "done",
      round: 1,
      at_ms: 50,
      status: "yes",
      data: { done_when: { text: "Dark theme" } },
    });
    const run: Recording = {
      ...customRun,
      task: { goal: "Turn on dark theme", done_when: { text: "Dark theme" } },
      events: [...customRun.events, doneEvent],
    };
    const details = describeEvent(run, run.events.length - 1);
    expect(details.lead).toBe("Code checked the screen: “Dark theme” needs to be on the screen.");
    expect(details.goal).toEqual({ text: "Dark theme", checked: undefined });
    const story = describeRoundStory(run, 1, 0);
    const goalCheck = story?.sections[0]?.goalCheck;
    expect(goalCheck?.text).toBe("Dark theme");
    expect(goalCheck?.checked).toBeUndefined();
    expect(doneWhenNeed(goalCheck ?? { text: "" })).toBe("“Dark theme” needs to be on the screen");
  });

  it("leaves out the picture part of what was seen when a read has no picture", () => {
    const noPictureRead = baseEvent({
      piece: "read_screen",
      node: "first",
      round: 1,
      at_ms: 0,
      data: { reads: 1, changed: true, texts: ["Settings"] },
    });
    const run: Recording = { ...customRun, events: [noPictureRead] };
    const story = describeRoundStory(run, 1, 0);
    const readMeta = story?.sections[0]?.readMeta;
    expect(readMeta).toBe("read 1 time · Got the new page");
    expect(readMeta).not.toContain("Picture");
  });

  it("places phone markers as percentages using the run's device size", () => {
    const markers = phoneMarkers(customRun, 2);
    expect(markers.some((marker) => marker.variant === "pick" && marker.highlighted)).toBe(true);
    expect(markers[0]?.xPercent).toBeCloseTo(10);
    expect(markers[0]?.yPercent).toBeCloseTo(10);
    const actMarkers = phoneMarkers(customRun, 4);
    expect(actMarkers.some((marker) => marker.variant === "act" && marker.label === "tap")).toBe(true);
  });

  it("compares two runs with the same goal and finds the first difference", () => {
    const wait = readExample("airplane-wait");
    const noWait = readExample("airplane-no-wait");
    expect(wait.task.goal).toBe(noWait.task.goal);
    const stats = runStats(noWait);
    expect(stats.total).toBe(noWait.result.took_ms);
    expect(stats.readMs + stats.modelMs + stats.actMs + stats.checksMs).toBe(stats.total);
    expect(stats.models.length).toBeGreaterThan(0);
    expect(stats.wasted.length).toBeGreaterThan(0);
    const difference = firstDifference(wait, noWait);
    expect(difference?.round).toBeGreaterThan(0);
    expect(difference?.text.length).toBeGreaterThan(0);
    expect(timingNote(wait, noWait)).toContain("Timing already differed");
    const compared = compareRuns(wait, noWait);
    expect(compared.sameGoal).toBe(true);
    expect(compared.difference?.round).toBe(difference?.round);
    expect(defaultComparePair([wait, noWait])?.map((run) => run.id)).toEqual(["airplane-wait", "airplane-no-wait"]);
    expect(
      defaultComparePairFromSummaries([
        { id: "a", source: "local", broken: false, goal: "G", flowTitle: "F", state: "done", steps: 1, took_ms: 1, recorded: "2026-12-28T10:00:00Z", deviceName: "D" },
        { id: "b", source: "local", broken: false, goal: "G", flowTitle: "F", state: "done", steps: 1, took_ms: 1, recorded: "2026-12-28T10:00:00Z", deviceName: "D" },
      ])?.map((run) => run.id),
    ).toEqual(["a", "b"]);
    expect(resolveComparePair([wait.id, noWait.id], [wait, noWait])?.map((run) => run.id)).toEqual([wait.id, noWait.id]);
    expect(resolveComparePair([wait.id, wait.id], [wait])).toBeUndefined();
    expect(resolveComparePair([wait.id], [wait])).toBeUndefined();
    const otherGoal: Recording = { ...wait, id: "other-goal", task: { goal: "A different goal" } };
    expect(resolveComparePair([wait.id, otherGoal.id], [wait, otherGoal])).toBeUndefined();
  });
});
