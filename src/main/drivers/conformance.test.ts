import { describe, expect, it } from "vitest";
import { CONFORMANCE, type Rig } from "./conformance.js";
import { FakeDevice, FakeDriver, type Fault } from "./fake.js";

function fakeRig(...faults: readonly Fault[]): Rig {
  const device = new FakeDevice("tab-1", true, "hunter2-secret");
  return {
    driver: new FakeDriver([device], { faults }),
    target: device.id,
    button: "Check out",
    field: "Voucher",
    secretField: "Password",
    secret: device.secret,
    link: "Next page",
    replaceButton: () => device.replace("Check out"),
    changeElsewhere: () => device.replace("Clock"),
    loseConnectionAfterInput: () => {
      device.loseConnectionAfterInput = true;
    },
    whilePressed: (callback) => {
      device.whilePressed = callback;
    },
    received: () => device.received,
    pressed: () => device.pressed.size,
    running: () => device.running,
  };
}

describe("the driver contract, fake driver", () => {
  it.each(CONFORMANCE)("$name", async ({ run }) => {
    await expect(run(fakeRig())).resolves.toBeUndefined();
  });
});

describe("the conformance suite", () => {
  // Which cases must fail for a driver that is broken in this way.
  const caught: Record<Fault, readonly string[]> = {
    "acts-on-replaced": ["1."],
    "no-second-look": ["1."],
    "any-change-is-stale": ["2."],
    "accepts-any-state": ["3."],
    "ignores-refusal": ["6."],
    "goes-on-after-pause": ["4."],
    "keeps-pressed": ["4."],
    "sends-again": ["5."],
    "claims-done": ["5."],
    "sends-before-step": ["6."],
    "closes-the-users-app": ["8."],
    "tells-secrets": ["9."],
    "goes-on-after-page-change": ["a page change"],
  };

  it.each(Object.entries(caught))("catches a driver that %s", async (fault, expected) => {
    const failed: string[] = [];
    for (const { name, run } of CONFORMANCE) {
      await run(fakeRig(fault as Fault)).catch(() => failed.push(name));
    }
    for (const start of expected) expect(failed.some((name) => name.startsWith(start))).toBe(true);
  });
});
