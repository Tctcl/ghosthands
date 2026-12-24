import { useEffect, useState } from "react";
import type { DoctorCheck, DoctorTarget } from "../../../shared/devices.js";
import { onDoctorChecks, publishDoctorChecks } from "../workspace/doctorUpdates";

/** Settings can change on the phone itself, so the chip is checked again this often while it shows. */
const RECHECK_MS = 10_000;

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

function warningCount(checks: readonly DoctorCheck[]): number {
  return checks.filter((check) => check.status !== "ok").length;
}

/**
 * Warning and failure counts from the existing device doctor IPC, keyed by doctorTargetKey.
 * Used for the warning chip on each device's main screen. Checks only while `active`.
 */
export function useDoctorWarnings(targets: readonly DoctorTarget[], active: boolean): DoctorWarningCounts {
  const [counts, setCounts] = useState<DoctorWarningCounts>({});
  const targetsKey = targets.map(doctorTargetKey).join("|");

  useEffect(
    () =>
      onDoctorChecks((target, checks) => {
        const key = doctorTargetKey(target);
        const count = warningCount(checks);
        setCounts((previous) => (previous[key] === count ? previous : { ...previous, [key]: count }));
      }),
    [],
  );

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let loading = false;
    const list = targetsKey === "" ? [] : targetsKey.split("|");
    const load = async (): Promise<void> => {
      if (loading || document.hidden) return;
      loading = true;
      await Promise.all(
        list.map(async (entry) => {
          const target = parseDoctorTargetKey(entry);
          if (target === undefined) return;
          try {
            const result = await window.ghosthands.doctorList(target);
            if (!cancelled) publishDoctorChecks(target, result.checks);
          } catch {
            // Keep the last known count when the doctor cannot run right now.
          }
        }),
      );
      loading = false;
    };
    if (list.length === 0) return;
    void load();
    const timer = setInterval(() => void load(), RECHECK_MS);
    const onFocus = (): void => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [targetsKey, active]);

  return counts;
}
