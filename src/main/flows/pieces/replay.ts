import type { PieceRunner } from "../types.js";
import { errorMessage, shortMessage } from "./helpers.js";

/** Replays remembered steps when the host has them. Without a host function it fails silently. */
export const runReplay: PieceRunner = async (context) => {
  const replay = context.host.replay;
  if (replay === undefined) {
    return { outcome: { kind: "failed" }, event: null };
  }
  let worked = false;
  try {
    worked = (await replay.call(context.host)) === true;
  } catch (error) {
    const message = errorMessage(error);
    return {
      outcome: { kind: "failed", error: message },
      event: { status: "error", data: { message: shortMessage(message) } },
    };
  }
  if (worked) {
    return { outcome: { kind: "worked" }, event: { status: "ok", data: {} } };
  }
  return { outcome: { kind: "failed" }, event: { status: "failed", data: {} } };
};
