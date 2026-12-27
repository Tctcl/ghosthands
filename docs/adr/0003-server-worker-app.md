# ADR 0003: Server, workers and app

Status: **proposed**, 2026-12-27. Nothing here is built. Extends
[ADR 0001](0001-headless-core.md) and [ADR 0002](0002-device-driver-contract.md).

## Goal

One person's devices form one network. Any agent they allow can use any of them, by
the best way there is, and the person can watch, steer and stop it from anywhere.

Two uses decide the design:

1. **Do something for me.** "Update my Instagram profile", on whatever fits best now.
2. **Do this on 16 devices.** The same task on many real or virtual devices, for testing
   games and apps, comparing models or collecting training data.

## Three parts

| | Server | Worker | App |
| --- | --- | --- | --- |
| Runs on | One machine: a server or the PC | Every machine with something to control | Any PC, later a phone |
| Does | Agents connect here. Devices, rules, runs, logs | Drivers for the machine and what is plugged into it | Shows, steers, approves |
| Never does | Approve something by itself | Take orders from anyone but its own network | Touch a device directly |

- On one PC all three install and start together. No server or account is needed.
- ADR 0001's "core" becomes server and worker. The line between them is ADR 0002's
  contract, which was made so that a driver can run elsewhere.
- **The driver runs where the cable is.** A Switch plugged into the PC is controlled by the
  PC's worker. USB itself is not sent over the network.
- Pictures go from the worker to whoever needs them, not always through the server.

## One owner

A network has one identity: its owner. Every server, worker and app has its own key, and the
owner's app adds it once. Removing one makes its key useless at once. Agents and scripts have
a token each. Sharing a network with other people is not planned.

**The server is the best target for an attacker, so workers don't trust it blindly.** What an
agent may do is signed by the owner's app, and each worker checks that itself. "Stop" on a
device works without the server.

## How much an agent may do

Set for each agent and group of devices, by the owner only.

| Level | Asks | For |
| --- | --- | --- |
| **Ask** (default) | Once per task, then before anything on the list below | Getting to know an agent |
| **YOLO light** | Only before the list below | Everyday work |
| **YOLO** | Never | Agents that work alone, throwaway devices |

**The list:** paying, deleting an account, wiping or flashing a device, deleting many things at
once, changing passwords or security settings, posting publicly and messaging people. The
owner can take entries off it, for one agent or for all (decided 2026-12-27).
When nobody answers in YOLO light, that one step is skipped and the agent is told.

**Built 2026-12-27 in today's app,** with these choices:

- A level belongs to a token. An agent can choose its name, so a name proves nothing. All agents
  with the shared token have one level. Levels per group of devices come with the server; until
  then the phones an agent may use are limited separately.
- Entries come off the list per token.
- Risky steps are found by the words on a button. That misses some.
- Before an agent clears an app's data it asks too. Scripts don't: the user wrote them.
- "Ask" still means once per device or website and use. Once per task needs tasks first.
- Recording doesn't exist yet. Browsers still need a panel that shows them, also in YOLO.

**True at every level, because it doesn't limit the work:**

- Everything is shown or recorded, and logged. Without a watcher, YOLO turns recording on.
- Stop and pause always win.
- An agent can't raise its own level, add devices or answer for the owner.
- Passwords are filled in for the agent and not shown to it.

**What YOLO can't promise.** A web page or message can carry instructions for the agent, and
[most defences against that have been broken](https://arxiv.org/abs/2510.09023). In YOLO nothing
stops the agent from following them. An agent that controls a whole desktop under the owner's
account can also reach what Ghosthands stores there. So the app says this once when YOLO is
turned on, and recommends a separate account, machine or virtual device. The owner's key is
best kept on another device than the one the agent controls.

## Choosing a way

An agent asks for the ways to reach something. The answer lists devices with what they can do,
whether the site or app is signed in there, whether the owner is using it now, and the level.
The agent chooses, or the owner does. Suggested order:

1. The owner has it open: offer to help there. Never take over without a yes.
2. A browser or virtual device of the agent's own that is signed in.
3. The same, after filling in the login.
4. The owner's own browser, phone or desktop.

What the owner is looking at is only told to agents if the owner turns that on.

## Many devices at once

- A **group** is a set of devices, real or virtual. A **run** is one task on each of them.
- Each device has its own agent session. One writer per device stays true.
- Virtual devices start from the same saved state and are reset afterwards.
- The result is a table: device, outcome, time, calls, tokens, recording.
- The machine sets the limit. Before a run, the worker says how many it can carry.

**Training** gets a second door in the script API: reset, look, act, reward, as in Gymnasium. It
doesn't go through MCP, which is too slow for it. A normal Android emulator
[can't be stepped in lock-step](https://arxiv.org/abs/2105.13231), so testing, comparing and
collecting data come first and fast training later, with games that support it.

Not a goal: running many accounts on services that forbid it.

## Steps

1. Levels, in today's app. Useful at once and needs no split.
2. Android onto the driver contract, then worker and server as separate processes on one PC.
3. A second machine: pairing, keys, the link. A spike compares iroh and Tailscale first.
4. Ways, browsers that stay signed in, filling in logins, copying between devices.
5. Groups and runs with virtual devices.
6. Desktop driver. 7. A worker on the phone. 8. Going online through another device.

## Decisions this would change

- QUESTIONS 37: Android 1.0 is no longer the next goal.
- QUESTIONS 38: choosing YOLO without a watcher also chooses recording.
- QUESTIONS 43: this computer's addresses are always blocked. Testing a game or app under
  development needs them, so the owner could allow single ports.
- AGENTS.md: "only the main process" becomes "only a worker" for devices.

## Open

- Which link: iroh, Tailscale or both. A new dependency, so it needs a yes.
- Where the owner's key lives when there is only one PC.
- Recording: how long it is kept and how much space it may take.
