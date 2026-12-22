import { useState } from "react";
import { canRestartUpdate } from "../../../shared/updates.js";
import { useUpdateState } from "./useUpdateState";

/** Small top-bar pill for a downloaded update or a package-manager update. Never restarts on its own. */
export function UpdateBanner() {
  const { state } = useUpdateState();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string>();

  if (state === undefined) return null;

  if (canRestartUpdate(state)) {
    return (
      <div className="update-pill" role="status" title={error ?? `Restart Ghosthands to install version ${state.latestVersion ?? ""}`}>
        <span className="dot ready" />
        <span className="update-pill-text">Update ready</span>
        <button
          type="button"
          className="btn xs primary"
          onClick={() => {
            setError(undefined);
            void window.ghosthands.restartToUpdate().then(
              (result) => {
                if (!result.ok) setError(result.error);
              },
              (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
            );
          }}
        >
          Restart
        </button>
      </div>
    );
  }

  if (state.phase === "available" && state.latestVersion !== undefined && state.updateCommand !== undefined) {
    const command = state.updateCommand;
    return (
      <button
        type="button"
        className="update-pill update-pill-button"
        title={`Update version ${state.latestVersion} with: ${command}`}
        onClick={() => {
          void window.ghosthands.copyText(command).then(
            () => {
              setCopied(true);
              setError(undefined);
            },
            () => setError("Could not copy the update command."),
          );
        }}
      >
        <span className="dot warn" />
        <span className="update-pill-text">{copied ? "Command copied" : "Update available"}</span>
      </button>
    );
  }

  return null;
}
