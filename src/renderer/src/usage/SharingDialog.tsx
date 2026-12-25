import { useEffect, useRef, useState, type ReactNode } from "react";
import { SharingStep } from "../onboarding/SharingStep";
import { useUsage } from "./useUsage";

/** Asks people who finished setup before sharing existed, once. "Ask me later" asks again at the next start. */
export function SharingDialog({ setupDone, children }: { readonly setupDone: boolean; /** Shown once this question is out of the way. */ readonly children?: ReactNode }) {
  const usage = useUsage();
  // Only what was true at launch counts: new users are asked in setup instead.
  const [closed, setClosed] = useState(!setupDone);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const open = !closed && usage.state?.available === true && !usage.state.settings.answered;

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.showModal();
    // Otherwise the first choice gets the focus ring and looks recommended.
    titleRef.current?.focus();
  }, [open]);

  if (!open) return usage.state === undefined ? null : children;
  const close = (): void => setClosed(true);
  return (
    <dialog ref={dialogRef} className="dialog usage-dialog" aria-labelledby="usage-dialog-title" onClose={close}>
      <h2 ref={titleRef} id="usage-dialog-title" className="heading" tabIndex={-1}>
        Help improve Ghosthands
      </h2>
      <SharingStep usage={usage} onChosen={close} />
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={close}>
          Ask me later
        </button>
      </div>
    </dialog>
  );
}
