import { useEffect, useState } from "react";
import type { DoctorTarget } from "../../../shared/devices.js";

export type DoctorWarningCounts = Readonly<Record<string, number>>;

export function doctorTargetKey(target: DoctorTarget): string {
  return `${target.kind}:${target.id}`;
}

function parseDoctorTargetKey(key: string): DoctorTarget | undefined {
  const separator = key.indexOf(":");
  if (separator <= 0) return undefined;
  const kind = key.slice(0, separator);
  const id = key.slice(separator + 1);
  if (id === "") return undefined;
  if (kind === "android") return { kind: "android", id };
  if (kind === "switch") return { kind: "switch", id };
  return undefined;
}

/**
 * Warning and failure counts from the existing device doctor IPC, keyed by doctorTargetKey.
 * Used for the warning chip on each device's main screen.
 */
export function useDoctorWarnings(targets: readonly DoctorTarget[]): DoctorWarningCounts {
  const [counts, setCounts] = useState<DoctorWarningCounts>({});
  const targetsKey = targets.map(doctorTargetKey).join("|");

  useEffect(() => {
    let cancelled = false;
    const list = targetsKey === "" ? [] : targetsKey.split("|");
    const load = async (): Promise<void> => {
      for (const entry of list) {
        if (cancelled) return;
        const target = parseDoctorTargetKey(entry);
        if (target === undefined) continue;
        try {
          const result = await window.ghosthands.doctorList(target);
          if (cancelled) return;
          const count = result.checks.filter((check) => check.status !== "ok").length;
          const key = doctorTargetKey(target);
          setCounts((previous) => (previous[key] === count ? previous : { ...previous, [key]: count }));
        } catch {
          // Keep the last known count when the doctor cannot run right now.
        }
      }
    };
    if (list.length === 0) return;
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [targetsKey]);

  return counts;
}
