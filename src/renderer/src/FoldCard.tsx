import { useId, useState, type ReactNode } from "react";
import { Icon } from "./Icons";

/**
 * A card that opens and closes from its whole head, with a chevron on the right.
 * The body only mounts while open, so closed cards take the same padding as any other card.
 */
export function FoldCard({
  title,
  children,
  defaultOpen = false,
  className,
}: {
  readonly title: string;
  readonly children?: ReactNode;
  readonly defaultOpen?: boolean;
  readonly className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <div className={className === undefined ? "settings-card fold-card" : `settings-card fold-card ${className}`}>
      <button
        type="button"
        className="fold-card-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="label fold-card-title">{title}</span>
        <Icon name="chevron" size="xs" className={open ? "fold-card-chevron is-open" : "fold-card-chevron"} />
      </button>
      {open && (
        <div id={bodyId} className="fold-card-body">
          {children}
        </div>
      )}
    </div>
  );
}
