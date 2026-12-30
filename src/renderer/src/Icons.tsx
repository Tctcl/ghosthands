import type { ReactNode } from "react";

export type IconName =
  | "phone"
  | "pause"
  | "play"
  | "sliders"
  | "plug"
  | "chevron"
  | "collapse"
  | "back"
  | "home"
  | "recents"
  | "wake"
  | "rotate"
  | "volume"
  | "clipboard"
  | "notifications"
  | "files"
  | "copy"
  | "search"
  | "keyboard"
  | "camera"
  | "fullscreen"
  | "popout"
  | "sun"
  | "moon"
  | "key"
  | "terminal"
  | "code"
  | "usb"
  | "info"
  | "x"
  | "check"
  | "video"
  | "gamepad"
  | "wifi"
  | "external"
  | "refresh"
  | "pointer"
  | "layers"
  | "timeline"
  | "pin"
  | "shield"
  | "chat"
  | "macro"
  | "plus"
  | "more"
  | "arrow-up"
  | "arrow-down"
  | "chess"
  | "globe"
  | "monitor";

function iconContent(name: IconName): ReactNode {
  switch (name) {
    case "phone":
      return (
        <>
          <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
          <path d="M10.5 18.5h3" />
        </>
      );
    case "pause":
      return <path d="M8 5v14M16 5v14" strokeWidth="2.4" />;
    case "play":
      return <path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none" />;
    case "sliders":
      return (
        <>
          <path d="M4 7h7M15 7h5M4 12h2M10 12h10M4 17h9M17 17h3" />
          <circle cx="13" cy="7" r="2" />
          <circle cx="8" cy="12" r="2" />
          <circle cx="15" cy="17" r="2" />
        </>
      );
    case "plug":
      return <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />;
    case "chevron":
      return <path d="M6 9l6 6 6-6" />;
    case "collapse":
      return (
        <>
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <path d="M9 4v16M15.5 9.5L13 12l2.5 2.5" />
        </>
      );
    case "back":
      return <path d="M19 12H5M11 6l-6 6 6 6" />;
    case "home":
      return <path d="M3.5 11.5L12 4l8.5 7.5M5.5 10v9.5h13V10M9.5 19.5v-5.5h5v5.5" />;
    case "recents":
      return (
        <>
          <rect x="7" y="7" width="12" height="12" rx="2" />
          <path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </>
      );
    case "wake":
      return <path d="M12 3v9M6.5 6.5a7.5 7.5 0 1 0 11 0" />;
    case "rotate":
      return <path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" />;
    case "volume":
      return <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.5 4.5 0 0 1 0 6M18.2 6.3a8.5 8.5 0 0 1 0 11.4" />;
    case "clipboard":
      return (
        <>
          <rect x="5" y="5" width="14" height="16" rx="2" />
          <path d="M9 5V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1M9 11h6M9 15h4" />
        </>
      );
    case "notifications":
      return (
        <>
          <path d="M6 17h12l-1.5-2.5V10a4.5 4.5 0 0 0-9 0v4.5z" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </>
      );
    case "files":
      return (
        <>
          <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3l2 2.5h7A2.5 2.5 0 0 1 20.5 10v6.5A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5z" />
          <path d="M8 13h8M8 16h5" />
        </>
      );
    case "copy":
      return (
        <>
          <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
          <path d="M15.5 8.5V6A2 2 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </>
      );
    case "keyboard":
      return (
        <>
          <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
          <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10" />
        </>
      );
    case "camera":
      return (
        <>
          <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
          <path d="M15.5 10.5l5-3v9l-5-3z" />
        </>
      );
    case "fullscreen":
      return <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />;
    case "popout":
      return (
        <>
          <rect x="3" y="5" width="12" height="12" rx="2" />
          <path d="M14 4h6v6M20 4l-9 9" />
        </>
      );
    case "sun":
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.66 6.34l1.41-1.41" />
        </>
      );
    case "moon":
      return <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z" />;
    case "key":
      return (
        <>
          <circle cx="8" cy="14" r="4" />
          <path d="M11 11l8-8M16 6l3 3M14 8l2 2" />
        </>
      );
    case "terminal":
      return (
        <>
          <rect x="2.5" y="4" width="19" height="16" rx="2.5" />
          <path d="M7 9l3 3-3 3M12.5 15H17" />
        </>
      );
    case "code":
      return <path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5M13.5 5l-3 14" />;
    case "usb":
      return (
        <>
          <path d="M12 21V4M12 4l-2.5 2.5M12 4l2.5 2.5M12 15l-4-2.5V9.5M12 17l4-2.5v-3" />
          <circle cx="12" cy="21" r="1.2" />
          <circle cx="8" cy="8.5" r="1.3" />
          <rect x="14.5" y="9.5" width="3" height="3" rx="0.5" />
        </>
      );
    case "info":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6M12 7.5v.5" />
        </>
      );
    case "x":
      return <path d="M6 6l12 12M18 6L6 18" />;
    case "check":
      return <path d="M5 12.5l4.5 4.5L19 7.5" />;
    case "video":
      return (
        <>
          <rect x="3" y="6.5" width="12.5" height="11" rx="2.5" />
          <path d="M15.5 10.5l5-3v9l-5-3z" />
        </>
      );
    case "gamepad":
      return (
        <>
          <path d="M7 8h10a4.5 4.5 0 0 1 4.3 5.7l-.9 3a2.6 2.6 0 0 1-4.4 1.2L14.5 16h-5L8 17.9a2.6 2.6 0 0 1-4.4-1.2l-.9-3A4.5 4.5 0 0 1 7 8z" />
          <path d="M8 11v4M6 13h4M15.5 12h.01M18 14h.01" />
        </>
      );
    case "wifi":
      return (
        <>
          <path d="M3 9.5a14 14 0 0 1 18 0M6.5 13a8.5 8.5 0 0 1 11 0M10 16.5a3 3 0 0 1 4 0" />
          <circle cx="12" cy="19.5" r="0.9" fill="currentColor" stroke="none" />
        </>
      );
    case "external":
      return <path d="M14 4h6v6M20 4l-9 9M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" />;
    case "refresh":
      return <path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" />;
    case "pointer":
      return <path d="M5 3.5l13 7-6.4 1.5-2.8 6.2z" />;
    case "layers":
      return <path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5" />;
    case "timeline":
      return <path d="M4 6h16M4 12h10M4 18h13" />;
    case "pin":
      return <path d="M9 3h6l-1 6 4 3v2h-5v7l-1 1-1-1v-7H6v-2l4-3z" />;
    case "chat":
      return <path d="M4 5.5h16v11H10l-4.5 3.5v-3.5H4zM8.5 9.5h7M8.5 12.5h4" />;
    case "macro":
      return <path d="M4 6h15M4 11.5h6M4 17h6M14 11l6 4-6 4z" />;
    case "chess":
      return <path d="M9 19c0-4 2-5 2-8h2c0 3 2 4 2 8zM7 21h10M12 4a3.2 3.2 0 1 1 0 6.4A3.2 3.2 0 0 1 12 4z" />;
    case "plus":
      return <path d="M12 5v14M5 12h14" />;
    case "more":
      return (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      );
    case "arrow-up":
      return <path d="M12 19V5M6 11l6-6 6 6" />;
    case "arrow-down":
      return <path d="M12 5v14M6 13l6 6 6-6" />;
    case "shield":
      return <path d="M12 3l8 3v5.5c0 4.7-3.2 8.4-8 9.5-4.8-1.1-8-4.8-8-9.5V6zM9 12l2 2 4-4" />;
    case "globe":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.5 3.8 5.6 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.6-3.8-9S9.5 5.5 12 3z" />
        </>
      );
    case "monitor":
      return (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M8 20h8M12 16v4" />
        </>
      );
  }
}

export function Icon({
  name,
  size = "md",
  className,
}: {
  name: IconName;
  size?: "xs" | "sm" | "md";
  className?: string | undefined;
}) {
  const sizeClass = size === "md" ? "" : ` ${size}`;
  return (
    <svg
      className={`icon${sizeClass}${className === undefined ? "" : ` ${className}`}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {iconContent(name)}
    </svg>
  );
}
