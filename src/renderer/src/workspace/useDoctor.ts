import { useCallback, useEffect, useRef, useState } from "react";
import type { DeviceKind, DoctorCheck, DoctorTarget } from "../../../shared/devices.js";
import { publishDoctorChecks } from "./doctorUpdates";

/** How soon a setting changed on the phone itself shows on its page. */
const RECHECK_MS = 5_000;

export interface DoctorView {
  readonly checks: readonly DoctorCheck[];
  readonly loading: boolean;
  readonly error: string | undefined;
  /** True while a check reload or fix is running for this check id or fix id. */
  readonly busy: ReadonlySet<string>;
  readonly message: { readonly ok: boolean; readonly text: string } | undefined;
  readonly reload: () => void;
  readonly checkOne: (checkId: string) => Promise<void>;
  readonly fixOne: (checkId: string, fixId: string) => Promise<boolean>;
  readonly fixAll: () => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function targetFor(kind: DeviceKind, id: string): DoctorTarget {
  return { kind, id };
}

/** Runs the device doctor checks for one Android serial or Switch IP and applies fixes on click. */
export function useDoctor(kind: DeviceKind, id: string): DoctorView {
  const [checks, setCheckList] = useState<readonly DoctorCheck[]>([]);
  // Counts what the user started, so a background check that began earlier can't undo its result.
  const started = useRef(0);
  const running = useRef(0);
  const [loadedKey, setLoadedKey] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const currentKey = `${kind}:${id}`;

  const setChecks = useCallback(
    (next: readonly DoctorCheck[]) => {
      setCheckList(next);
      publishDoctorChecks(targetFor(kind, id), next);
    },
    [kind, id],
  );
  const begin = useCallback(() => {
    started.current += 1;
    running.current += 1;
  }, []);
  const end = useCallback(() => {
    running.current -= 1;
  }, []);

  const setBusyFlag = useCallback((key: string, on: boolean) => {
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const fetchChecks = useCallback(async (): Promise<void> => {
    begin();
    try {
      const result = await window.ghosthands.doctorList(targetFor(kind, id));
      setChecks(result.checks);
      setError(undefined);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoadedKey(`${kind}:${id}`);
      end();
      setRefreshing(false);
    }
  }, [kind, id, setChecks, begin, end]);

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.doctorList(targetFor(kind, id)).then(
      (result) => {
        if (cancelled) return;
        setChecks(result.checks);
        setError(undefined);
        setLoadedKey(`${kind}:${id}`);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setError(errorText(cause));
        setLoadedKey(`${kind}:${id}`);
      },
    );
    let checking = false;
    const recheck = async (): Promise<void> => {
      if (checking || document.hidden || running.current > 0) return;
      checking = true;
      const before = started.current;
      try {
        const result = await window.ghosthands.doctorList(targetFor(kind, id));
        if (!cancelled && before === started.current) {
          setChecks(result.checks);
          setError(undefined);
        }
      } catch {
        // Keep the last result; Check again shows what is wrong.
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void recheck(), RECHECK_MS);
    const onFocus = (): void => void recheck();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [kind, id, setChecks]);

  const reload = useCallback(() => {
    setRefreshing(true);
    setMessage(undefined);
    void fetchChecks();
  }, [fetchChecks]);

  const checkOne = useCallback(
    async (checkId: string): Promise<void> => {
      setBusyFlag(checkId, true);
      setMessage(undefined);
      begin();
      try {
        const result = await window.ghosthands.doctorCheck(targetFor(kind, id), checkId);
        setCheckList((current) =>
          current.map((check) => (check.id === checkId ? result.check : check)),
        );
      } catch (cause) {
        setMessage({ ok: false, text: errorText(cause) });
      } finally {
        end();
        setBusyFlag(checkId, false);
      }
    },
    [kind, id, setBusyFlag, begin, end],
  );

  const fixOne = useCallback(
    async (checkId: string, fixId: string): Promise<boolean> => {
      setBusyFlag(checkId, true);
      setMessage(undefined);
      begin();
      try {
        const outcome = await window.ghosthands.doctorFix(targetFor(kind, id), fixId);
        if (outcome.checks !== undefined) setChecks(outcome.checks);
        else {
          const result = await window.ghosthands.doctorList(targetFor(kind, id));
          setChecks(result.checks);
        }
        setMessage({ ok: outcome.ok, text: outcome.message });
        return outcome.ok;
      } catch (cause) {
        setMessage({ ok: false, text: errorText(cause) });
        return false;
      } finally {
        end();
        setBusyFlag(checkId, false);
      }
    },
    [kind, id, setBusyFlag, setChecks, begin, end],
  );

  const fixAll = useCallback(async (): Promise<void> => {
    const fixable = checks.filter(
      (check) => check.status !== "ok" && check.fixActionId !== undefined,
    );
    if (fixable.length === 0) return;
    const keys = fixable.map((check) => check.id);
    setBusy((current) => new Set([...current, ...keys]));
    setMessage(undefined);
    begin();
    const notes: string[] = [];
    let allOk = true;
    for (const check of fixable) {
      const fixId = check.fixActionId;
      if (fixId === undefined) continue;
      try {
        const outcome = await window.ghosthands.doctorFix(targetFor(kind, id), fixId);
        if (!outcome.ok) allOk = false;
        notes.push(outcome.message);
      } catch (cause) {
        allOk = false;
        notes.push(errorText(cause));
      }
    }
    try {
      const result = await window.ghosthands.doctorList(targetFor(kind, id));
      setChecks(result.checks);
      setError(undefined);
    } catch (cause) {
      allOk = false;
      notes.push(errorText(cause));
    }
    end();
    setBusy((current) => {
      const next = new Set(current);
      for (const key of keys) next.delete(key);
      return next;
    });
    setMessage({ ok: allOk, text: notes.join(" ") });
  }, [checks, kind, id, setChecks, begin, end]);

  const loading = loadedKey !== currentKey || refreshing;
  const visibleChecks = loadedKey === currentKey ? checks : [];
  const visibleError = loadedKey === currentKey ? error : undefined;
  return { checks: visibleChecks, loading, error: visibleError, busy, message, reload, checkOne, fixOne, fixAll };
}
