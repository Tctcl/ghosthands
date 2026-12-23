import { useState } from "react";
import type { UsageDeleteResult } from "../../../shared/usage/index.js";
import type { UsageController } from "./useUsage";
import { deleteWarning, lastSentText, sharedRunsText } from "./sharingSettings";

export interface SharedRunsCardProps {
  readonly usage: UsageController;
  readonly sharedRuns: number;
  readonly lastSentAt: string | undefined;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : "The request failed. Try again.";
}

function deletedText(result: UsageDeleteResult): string {
  return result.ok ? `Deleted ${sharedRunsText(result.deleted)} from the server.` : result.error;
}

/** Last send, the read-only preview, and the delete with its confirm step. */
export function SharedRunsCard({ usage, sharedRuns, lastSentAt }: SharedRunsCardProps) {
  const [preview, setPreview] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();

  const togglePreview = async (): Promise<void> => {
    if (preview !== undefined) {
      setPreview(undefined);
      return;
    }
    setNote(undefined);
    try {
      setPreview(await usage.preview());
    } catch (cause) {
      setNote(messageOf(cause));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    setBusy(true);
    const result = await usage.deleteShared();
    setBusy(false);
    setConfirming(false);
    setNote(deletedText(result));
  };

  return (
    <div className="settings-card">
      <h3 className="label">What was shared</h3>
      <p className="small">{lastSentText(lastSentAt)}</p>
      <p className="small muted">
        {sharedRuns === 0 ? "No app runs are on the server." : `${sharedRunsText(sharedRuns)} on the server.`}
      </p>
      <div className="usage-actions">
        <button type="button" className="btn sm" aria-expanded={preview !== undefined} onClick={() => void togglePreview()}>
          {preview === undefined ? "See what is sent" : "Hide what is sent"}
        </button>
        <button
          type="button"
          className="btn sm danger"
          disabled={sharedRuns === 0 || busy || confirming}
          onClick={() => setConfirming(true)}
        >
          Delete what I shared
        </button>
      </div>
      {preview !== undefined && (
        <pre className="usage-preview" tabIndex={0} aria-label="What is sent">
          {preview}
        </pre>
      )}
      {confirming && (
        <div className="usage-confirm" role="alertdialog" aria-label="Confirm delete">
          <p className="small">{deleteWarning(sharedRuns)}</p>
          <div className="usage-actions">
            <button type="button" className="btn sm danger" disabled={busy} onClick={() => void confirmDelete()}>
              Delete
            </button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {note !== undefined && (
        <p className="small" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
