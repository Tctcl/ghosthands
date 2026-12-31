import { createHash } from "node:crypto";
import { canonicalFlow, type Flow } from "../../shared/flows/format.js";

/** A stable sha256 hash of a flow's behaviour, as canonicalFlow writes it. */
export function flowFingerprint(flow: Flow): string {
  return createHash("sha256").update(canonicalFlow(flow)).digest("hex");
}
