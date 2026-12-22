import type { DeviceIcon } from "../../../shared/looks.js";

function iconPaths(icon: DeviceIcon) {
  switch (icon) {
    case "phone":
      return (
        <>
          <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
          <path d="M10.5 18.5h3" />
        </>
      );
    case "tablet":
      return (
        <>
          <rect x="4" y="3" width="16" height="18" rx="2.2" />
          <path d="M10.5 18h3" />
        </>
      );
    case "switch":
      return (
        <>
          <rect x="3.5" y="6" width="17" height="12" rx="4" />
          <path d="M9 6v12M15 6v12" />
          <circle cx="6.4" cy="10.2" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="17.6" cy="13.8" r="0.8" fill="currentColor" stroke="none" />
        </>
      );
    case "handheld":
      return (
        <>
          <rect x="2.5" y="7" width="19" height="10" rx="3.5" />
          <rect x="7.5" y="9.5" width="9" height="5" rx="1" />
          <path d="M5 11.2v1.6M4.2 12h1.6M17.8 11.6h.01M19.4 12.8h.01" />
        </>
      );
    case "tv":
      return (
        <>
          <rect x="3" y="4.5" width="18" height="12" rx="2" />
          <path d="M8.5 20h7M12 16.5V20" />
        </>
      );
    case "watch":
      return (
        <>
          <rect x="7" y="6.5" width="10" height="11" rx="3" />
          <path d="M9.5 6.5L9 2.8h6l-.5 3.7M9.5 17.5L9 21.2h6l-.5-3.7M12 10v2.2l1.4.9" />
        </>
      );
  }
}

/** One glyph from the fixed device icon set. */
export function DeviceIconGlyph({
  icon,
  size = "md",
  className,
}: {
  icon: DeviceIcon;
  size?: "sm" | "md" | "lg";
  className?: string | undefined;
}) {
  const sizeClass = size === "md" ? "" : ` ${size}`;
  return (
    <svg
      className={`device-glyph${sizeClass}${className === undefined ? "" : ` ${className}`}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {iconPaths(icon)}
    </svg>
  );
}
