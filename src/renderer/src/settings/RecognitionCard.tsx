import { useEffect, useState } from "react";
import type { RecognitionPart, RecognitionState } from "../../../shared/recognition.js";

const LABELS: Readonly<Record<RecognitionPart, { readonly name: string; readonly about: string }>> = {
  text: { name: "Text", about: "Reads text in games, videos and pictures." },
  speech: { name: "Speech", about: "Writes down what the phone's microphone hears or what it plays." },
};

function status({ status: now, bytes, progress, offered }: RecognitionState): string {
  if (!offered) return "Not available on this PC.";
  const size = `${Math.round(bytes / 1_000_000)} MB`;
  if (now === "getting") return `Downloading, ${Math.round(progress * 100)}% of ${size}.`;
  return now === "ready" ? `Ready. Uses ${size}.` : `Downloads ${size} when an agent first needs it.`;
}

/** The two models that run on this PC: whether they are here, and a way to get or remove them. */
export function RecognitionCard() {
  const [states, setStates] = useState<readonly RecognitionState[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    const load = (): void => {
      window.ghosthands.recognitionStates().then(
        (list) => active && setStates(list),
        () => undefined,
      );
    };
    load();
    const timer = setInterval(load, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const run = (work: Promise<{ readonly ok: boolean; readonly error?: string }>): void => {
    setError(undefined);
    work.then(
      (result) => {
        if (!result.ok) setError(result.error ?? "That didn't work. Try again.");
      },
      (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  };

  return (
    <div className="settings-card">
      <h3 className="label">Text and speech</h3>
      <p className="small muted">Agents can have text and speech recognised on this PC. Pictures and sound are not sent anywhere for it.</p>
      {states.map((state) => (
        <div key={state.part} className="settings-card-head">
          <div className="small">
            <strong>{LABELS[state.part].name}</strong>
            <div className="muted">
              {LABELS[state.part].about} {status(state)}
              {state.problem !== undefined && ` ${state.problem}`}
            </div>
          </div>
          {state.offered && state.status === "missing" && (
            <button type="button" className="btn" onClick={() => run(window.ghosthands.getRecognition(state.part))}>
              Download
            </button>
          )}
          {state.offered && state.status !== "missing" && (
            <button type="button" className="btn" onClick={() => run(window.ghosthands.removeRecognition(state.part))}>
              {state.status === "getting" ? "Cancel" : "Remove"}
            </button>
          )}
        </div>
      ))}
      {error !== undefined && (
        <p className="small error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
