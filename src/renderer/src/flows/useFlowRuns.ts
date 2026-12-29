import { useCallback, useEffect, useState } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import type { FlowRunSource, FlowRunSummary } from "../../../shared/flows/runs.js";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface FlowRunsController {
  readonly loading: boolean;
  readonly runs: readonly FlowRunSummary[];
  readonly error: string | undefined;
  readonly refresh: () => Promise<void>;
}

interface RunsState {
  readonly loading: boolean;
  readonly runs: readonly FlowRunSummary[];
  readonly error: string | undefined;
}

function listError(cause: unknown): string {
  return `Could not read flow runs: ${errorText(cause)} Check that the app's data folder is readable, then try again.`;
}

export function useFlowRuns(): FlowRunsController {
  const [state, setState] = useState<RunsState>({ loading: true, runs: [], error: undefined });

  useEffect(() => {
    let cancelled = false;
    window.ghosthands.flowRuns.list().then(
      (result) => {
        if (cancelled) return;
        if (result.ok) setState({ loading: false, runs: result.runs, error: undefined });
        else setState({ loading: false, runs: [], error: result.error });
      },
      (cause: unknown) => {
        if (cancelled) return;
        setState({ loading: false, runs: [], error: listError(cause) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    setState((current) => ({ ...current, loading: true }));
    try {
      const result = await window.ghosthands.flowRuns.list();
      if (result.ok) setState({ loading: false, runs: result.runs, error: undefined });
      else setState((current) => ({ ...current, loading: false, error: result.error }));
    } catch (cause) {
      setState((current) => ({ ...current, loading: false, error: listError(cause) }));
    }
  }, []);

  return { loading: state.loading, runs: state.runs, error: state.error, refresh };
}

export type FlowRunLoad =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly run: Recording; readonly source: FlowRunSource }
  | { readonly kind: "error"; readonly error: string };

export interface FlowRunController {
  readonly state: FlowRunLoad;
  readonly reload: () => void;
}

export function useFlowRun(id: string | undefined, refreshKey: number): FlowRunController {
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly state: FlowRunLoad }>({
    key: "",
    state: { kind: "idle" },
  });
  const key = `${id ?? ""}|${refreshKey}|${reloadKey}`;

  useEffect(() => {
    if (id === undefined) return;
    let cancelled = false;
    window.ghosthands.flowRuns.read(id).then(
      (result) => {
        if (cancelled) return;
        setLoaded({
          key,
          state: result.ok
            ? { kind: "ready", run: result.run, source: result.source }
            : { kind: "error", error: result.error },
        });
      },
      (cause: unknown) => {
        if (cancelled) return;
        setLoaded({
          key,
          state: {
            kind: "error",
            error: `Could not read this run: ${errorText(cause)} Try again or remove the broken run.`,
          },
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id, key]);

  const state: FlowRunLoad =
    id === undefined ? { kind: "idle" } : loaded.key === key ? loaded.state : { kind: "loading" };
  const reload = useCallback(() => setReloadKey((value) => value + 1), []);
  return { state, reload };
}

export interface PictureLookup {
  readonly kind: "loading" | "ready" | "error";
  readonly url?: string;
  readonly message?: string;
}

export interface RunPictures {
  readonly get: (name: string) => PictureLookup;
}

interface PictureEntry {
  readonly url?: string;
  readonly error?: string;
}

interface PictureState {
  readonly run: Recording | undefined;
  readonly entries: Readonly<Record<string, PictureEntry>>;
}

/** Loads the run's pictures as blob URLs and revokes them when the run changes or unmounts. */
export function useRunPictures(run: Recording | undefined): RunPictures {
  const [state, setState] = useState<PictureState>({ run: undefined, entries: {} });

  useEffect(() => {
    if (run === undefined) return;
    const names: string[] = [];
    for (const event of run.events) {
      if (event.piece === "read_screen" && event.data.picture !== undefined && !names.includes(event.data.picture)) {
        names.push(event.data.picture);
      }
    }
    let cancelled = false;
    const urls: string[] = [];
    const store = (name: string, entry: PictureEntry): void => {
      if (cancelled) return;
      setState((current) => ({
        run,
        entries: current.run === run ? { ...current.entries, [name]: entry } : { [name]: entry },
      }));
    };
    for (const name of names) {
      window.ghosthands.flowRuns.picture(run.id, name).then(
        (result) => {
          if (result.ok) {
            const buffer = new ArrayBuffer(result.bytes.byteLength);
            new Uint8Array(buffer).set(result.bytes);
            const blob = new Blob([buffer], { type: result.mimeType });
            const url = URL.createObjectURL(blob);
            urls.push(url);
            store(name, { url });
          } else {
            store(name, { error: result.error });
          }
        },
        (cause: unknown) => {
          store(name, {
            error: `Could not read this picture: ${errorText(cause)} Check the run folder and try again.`,
          });
        },
      );
    }
    return () => {
      cancelled = true;
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [run]);

  const entries = state.run === run ? state.entries : {};
  return {
    get: (name) => {
      const entry = entries[name];
      if (entry === undefined) return { kind: "loading" };
      if (entry.error !== undefined) return { kind: "error", message: entry.error };
      if (entry.url !== undefined) return { kind: "ready", url: entry.url };
      return { kind: "loading" };
    },
  };
}
