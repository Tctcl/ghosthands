import type { ReactNode } from "react";
import { Icon } from "../Icons";
import "./tools.css";

/** The right sidebar while a tool, such as game controls, is open. The agent chat uses the same place. */
export function ToolSidebar({
  title,
  note,
  closeLabel,
  onClose,
  children,
}: {
  readonly title: string;
  readonly note: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <aside className="tool-sidebar" aria-label={title}>
      <header className="tool-side-head">
        <div>
          <h2>{title}</h2>
          <p className="small muted">{note}</p>
        </div>
        <button type="button" className="icon-btn sm" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <Icon name="x" size="sm" />
        </button>
      </header>
      <div className="tool-side-body">{children}</div>
    </aside>
  );
}
