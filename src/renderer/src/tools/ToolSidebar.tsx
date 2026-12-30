import type { ReactNode } from "react";
import { Icon } from "../Icons";
import "./tools.css";

/** The right sidebar while a tool, such as game controls, is open. The agent chat uses the same place. */
export function ToolSidebar({
  title,
  note,
  closeLabel,
  onClose,
  menu,
  children,
}: {
  readonly title: string;
  readonly note: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
  /** Extra header button, such as the panel's own menu. */
  readonly menu?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <aside className="tool-sidebar" aria-label={title}>
      <header className="tool-side-head">
        <div className="tool-side-title">
          <h2>{title}</h2>
          <p className="small muted">{note}</p>
        </div>
        <div className="tool-side-actions">
          {menu}
          <button type="button" className="icon-btn sm" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
            <Icon name="x" size="sm" />
          </button>
        </div>
      </header>
      <div className="tool-side-body">{children}</div>
    </aside>
  );
}
