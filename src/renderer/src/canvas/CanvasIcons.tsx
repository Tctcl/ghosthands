/** Small line icons used only by the canvas panels and controls. */
export function MonitorIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg className="canvas-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="12.5" rx="2.5" />
      <path d="M8.5 20h7M12 17v3" />
    </svg>
  );
}

export function DisplayIcon({ size = 16 }: { readonly size?: number }) {
  return (
    <svg className="canvas-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="3.5" width="16" height="17" rx="2.6" />
      <path d="M9.5 18h5" />
    </svg>
  );
}

export function WarningIcon({ size = 12 }: { readonly size?: number }) {
  return (
    <svg className="canvas-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4.5M12 17.2v.2" />
    </svg>
  );
}

export function SpeakerIcon({ muted, size = 15 }: { readonly muted?: boolean; readonly size?: number }) {
  return (
    <svg className="canvas-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      {muted === true ? (
        <path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5" />
      ) : (
        <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18.2 6.3a8.5 8.5 0 0 1 0 11.4" />
      )}
    </svg>
  );
}

export function GridIcon({ size = 14 }: { readonly size?: number }) {
  return (
    <svg className="canvas-svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
    </svg>
  );
}
