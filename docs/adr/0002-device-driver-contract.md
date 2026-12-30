# ADR 0002: The device driver contract

Status: **accepted**, 2026-12-27, and built for phones, browsers and desktop apps since 2026-12-30. Depends on [ADR 0001](0001-headless-core.md), step 1.

## The name

In this repo an **adapter** is already a JSON file that explains one app
(`src/shared/adapters`). So the code that connects a kind of device is a
**driver**, as in `DeviceDriver` (`src/shared/devices.ts`) and the roadmap.

## Context

`DeviceDriver` has a video source and an input sink made for touch and gamepads.
It has no way to say what an agent saw, whether that still holds, or what
happened to an action. When this was written the Android path didn't use it:
its rules lived in the hub.

Some of what we need exists there and should become the rule for every device:
`tap_element` looks again and taps nothing if the element is uncertain, a lost
connection is reported as "unknown, look first", and risky taps need a click.

## Decision

**A driver observes and acts. The core decides.** A driver never sees agent
tokens, never asks the user and never decides a permission.

```ts
interface Driver {
  readonly kind: string;               // "android", "browser", "desktop"
  readonly capabilities: Capabilities; // what it can observe, do and stream; limits
  discover(): Promise<Target[]>;
  open(target: TargetId, how: "attach" | "start", signal: AbortSignal): Promise<Session>;
}

interface Session {
  connected(): boolean;                // false once the connection is gone for good
  scope?(): string | undefined;        // the website or app, when known without looking
  observe(request: ObserveRequest, signal: AbortSignal): Promise<Observation>;
  act(batch: ActionBatch, signal: AbortSignal): Promise<ActResult>;
  stream?(kind: StreamKind, sink: FrameSink): StopStream;
  releaseAll(): Promise<void>;         // lift every finger, key and button
  onDialog?(listener: (event: DialogEvent) => void): void;
  cancelDialog?(by: "paused" | "left"): Promise<void>;
  close(): Promise<void>;              // an attached target keeps running
}

interface ObserveRequest {
  since?: string;                      // ask for changes only
  find?: string;
  all?: boolean | "helper";            // "helper" allows 5,001 elements and longer text
  picture?: boolean;
  log?: "console" | "requests";
}

interface Observation {
  readonly stateId: string;            // opaque
  readonly since?: string;             // set when this holds only the changes
  readonly elements: readonly Element[];
  readonly text: string;               // what the agent reads
  readonly scope?: string;             // the website or app, for permissions
  readonly address?: string;           // the page's own address, for websites
}

interface ActionBatch {
  readonly stateId: string;
  readonly actions: readonly Action[]; // 1 to 20
  readonly onStep: (step: Step) => Promise<void>; // core checks and draws, then lets it run
}

type Outcome = "done" | "stale" | "refused" | "held" | "failed" | "unknown";
```

### State ids

- A state id belongs to one session, one target and one agent. It dies with the
  session and is never valid after a restart.
- Just before each action the driver checks that its target is still the same
  element, in the same document, and reachable. If it is certain, it acts. If
  not, the outcome is `stale`, nothing is sent and the new state comes back.
- An unrelated change on the page doesn't make an action stale. Otherwise a
  clock or an advert would block every click.
- Actions by position are allowed only where the driver says so (games, canvas),
  and are marked as unchecked in the log.

### Batches

- Actions run in order and stop at the first outcome that isn't `done`.
- A batch also stops when the page or app changes underneath it, unless that
  action said it expects it.
- The answer holds the outcome of each action, a new state id and what changed.
  So acting and looking are one call.

### Written down first

Before an action is sent, the core logs what it is about to do. If the
connection or the process dies, that action is `unknown`. It is **never sent
again by itself**: the next call must observe first. Typed text is logged by
length only, as now.

### Permissions and pause

Before every action in a batch, not once per batch, `onStep` checks pause, who
is in control, the permission, whether it is a risky action, and the watcher
rule. Then the cursor is drawn, then the action runs. A question to the user
names that exact action. If the target changed before the answer, the yes no
longer counts.

Pause aborts the signal and calls `releaseAll()`. An agent's right is made of
agent, target and capability, with an optional scope such as a website or an app.

### Many devices

- One writer for each target, any number of readers. The core hands out the
  write lease; it ends on pause, takeover, disconnect or after a quiet time.
- A target is the smallest thing that can be used alone: a phone's display, a
  browser tab.
- A pool request ("any free browser") returns a target with its lease. When
  all are busy the agent hears so at once, with the number ahead of it.
- The driver states its limit, and the user can lower it.

## Conformance tests

One suite that runs against any driver with a fake device, and by hand against
a real one. A driver isn't listed as supported until it passes.

| Case | Must hold |
| --- | --- |
| Element replaced between observe and act | `stale`, nothing sent |
| Unrelated change elsewhere | Still acts |
| State id of another agent, session or run | Refused |
| Pause in the middle of a batch | The rest never runs, everything is released |
| Connection lost after sending | `unknown`, not sent again |
| Every action | `onStep` finished before anything reached the device |
| Two writers | The second is refused or waits, never mixed |
| Close after attach | The user's own app or tab is still open |
| Secret field | Its value is in no observation and no log |

The suite is `src/main/drivers/conformance.ts`. It runs each driver behind the
real host, and its own test breaks the fake driver in 13 ways to prove that every
one is noticed.

## As built (2026-12-30)

The types are in `src/main/drivers/contract.ts` and the core's side in
`src/main/drivers/host.ts`. Phones, browsers and desktop apps use them. Differences from the
sketch above, and what it left open:

| Point | As built | Why |
| --- | --- | --- |
| `Session.connected()` | New | The core has to know when to open a new session instead of closing a browser over one failed look |
| `Session.scope?()` | Optional | Lets a helper read the current website or program without a full look. Permission checks are the same as observing |
| `Session.stream`, `onDialog`, `cancelDialog` | Optional | Phones and browsers stream; dialog reports are only where a target can have dialogs |
| `Observation.scope`, `Step.scope` | New | Permissions for one website or app need to know where the agent is |
| `Observation.address` | New | A website's own address, for helpers and the agent |
| `Step.element`, `.around`, `.form` | New | The element, the words around it ("Yes" is only risky because of them), and the form an action would send. Untrusted page text can lead to a question, never to a permission. The host keeps 20 texts of 120 characters, and secret values are left out |
| `stopped` | New | Why a batch ended early. The host gives and logs one of `stale`, `paused`, `permission`, `watcher`, `limit` or `driver`, with a sentence for the agent |
| Saying no in `onStep` | It rejects | A driver that forgets to handle it still sends nothing |
| After `onStep` | The driver checks the element again | The user may take a minute to answer |
| State ids | The agent gets the host's id, never the driver's | A driver doesn't know agents, so it can't tell whose id it is |
| `Observation.text` | Must not hold the state id | It would be the driver's id, which no agent can use |
| After `unknown` | All state ids of that target end, for every agent | Nobody knows what the target looks like |
| `ObserveRequest.find`, `.picture` | New, with the browser driver | Searching a long page, and a picture only on request |
| `Observation.events`, `.settled`, `.picture` | New, with the browser driver | Dialogs, new tabs, downloads and file choosers; whether the wait ended by itself or at its limit |
| `answer`, `Observation.dialog`, `Step.dialog`, `Session.onDialog`, `cancelDialog` | New, with user control | A dialog stops the whole page. Its answer is an action like any other: checked, shown and logged. The driver reports each dialog, and the host cancels one on pause |
| `ObserveRequest.all` | New, with user control; `"helper"` for helpers | The first look is short. The whole list is on request; helpers may ask for up to 5,001 elements and longer text |
| After the user hands a target back | All state ids of it end | Nobody knows what the user changed |
| `StepResult.scrolled` | New, with the benchmark | Finding an element can scroll the view before `onStep`. The log says so, also when nothing was sent |
| `"pending"` from the permission rules | New, with the browser driver | The user hasn't answered yet. The batch is held and the agent makes the same call again |
| Looking | Also needs a watcher, and stops on pause | One rule for looking and acting. Watched includes recorded mode, so a core without a window can look where the user chose a recording |

## Drivers from other people

Not in the first version. The contract holds only plain data and calls, so a
driver can later run as its own process. That needs answers on trust and on what
such a process may reach, so it gets its own ADR.

## Drivers today

- **Android** (`src/main/drivers/android`): phones and displays behind the
  contract; passes the conformance suite. The hub supplies adb, screens and
  streams, and keeps the existing MCP tools and script API on the outside.
- **Browser** (`src/main/drivers/browser`): managed browsers and the user's
  own tabs; passes the conformance suite.
- **Desktop** (`src/main/drivers/desktop`): Windows apps through
  `native/desktop-helper`; unit tests with a fake helper and the helper's own
  Rust tests, no conformance rig of its own yet.
- **Switch**: gated code stays outside the contract for now. `DeviceDriver`
  and the old phone path were removed.

## What we take from NOCA, and where we differ

Taken: proposals are not authority, actions name an observation, in-flight
actions are recorded, unclear ones are looked into and not replayed.

Different: NOCA's page versioning covers only its desktop controller. Its paper
says the browser controller "rejects element indices it cannot resolve but does
not version the page" ([section 11](https://arxiv.org/abs/2612.29645)). It also
says approvals are oversight and not a security boundary. The same is true
here: whoever controls the device account can do what that account can do.
