import type { ReactNode } from "react";

type AudioIconName = "mic" | "speaker" | "speaker-muted" | "plus" | "warning" | "headset" | "link";

function content(name: AudioIconName): ReactNode {
  switch (name) {
    case "mic":
      return (
        <>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
        </>
      );
    case "speaker":
      return (
        <>
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18.2 6.3a8.5 8.5 0 0 1 0 11.4" />
        </>
      );
    case "speaker-muted":
      return (
        <>
          <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <path d="M16 9.5l5 5M21 9.5l-5 5" />
        </>
      );
    case "plus":
      return <path d="M12 5v14M5 12h14" />;
    case "warning":
      return (
        <>
          <path d="M12 3.5L21.5 20h-19z" />
          <path d="M12 9.5v5M12 17.5v.01" />
        </>
      );
    case "headset":
      return (
        <>
          <path d="M4.5 13v-1a7.5 7.5 0 0 1 15 0v1" />
          <rect x="3" y="13" width="4" height="6" rx="1.5" />
          <rect x="17" y="13" width="4" height="6" rx="1.5" />
        </>
      );
    case "link":
      return (
        <>
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        </>
      );
  }
}

export function AudioIcon({
  name,
  size = "md",
  className,
}: {
  readonly name: AudioIconName;
  readonly size?: "xs" | "sm" | "md";
  readonly className?: string | undefined;
}) {
  const sizeClass = size === "md" ? "" : ` ${size}`;
  return (
    <svg
      className={`icon${sizeClass}${className === undefined ? "" : ` ${className}`}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {content(name)}
    </svg>
  );
}
