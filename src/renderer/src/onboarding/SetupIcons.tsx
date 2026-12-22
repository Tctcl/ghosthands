import type { ReactNode } from "react";

function Svg({ size = 16, children }: { readonly size?: number; readonly children: ReactNode }) {
  return (
    <svg
      className="setup-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function WarningIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M12 3.5L21 19H3z" />
      <path d="M12 9v4.5M12 16.5v.5" />
    </Svg>
  );
}

export function MonitorIcon({ size = 18 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <rect x="3" y="4.5" width="18" height="12" rx="2.5" />
      <path d="M8.5 20h7M12 16.5V20" />
    </Svg>
  );
}

export function MicIcon({ size = 18 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6" />
    </Svg>
  );
}

export function GlobeIcon({ size = 14 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </Svg>
  );
}

export function LockIcon({ size = 14 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </Svg>
  );
}
