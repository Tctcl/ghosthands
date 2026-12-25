import { useEffect, useRef } from "react";
import { WHATS_NEW } from "../../../shared/whats-new.js";

export function WhatsNewList() {
  return (
    <ul className="news-list">
      {WHATS_NEW.items.map(({ title, text }) => (
        <li key={title}>
          <strong>{title}</strong>
          <p className="small muted">{text}</p>
        </li>
      ))}
    </ul>
  );
}

/** Shown once after an update that brings something new. */
export function WhatsNewDialog({ onClose }: { readonly onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="news-title">
        <h2 id="news-title" className="heading">
          {WHATS_NEW.title}
        </h2>
        <WhatsNewList />
        <div className="dialog-actions">
          <button ref={button} type="button" className="btn primary" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
