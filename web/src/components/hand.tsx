/** The Ghosthands mark, drawn inline so it can take an agent's colour. */
export function Hand({ size = 32, color = 'var(--ecto)', className }: { size?: number; color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden="true">
      <g fill={color}>
        <rect x="20" y="5" width="10" height="30" rx="5" />
        <circle cx="37.5" cy="22.5" r="5.5" />
        <circle cx="46" cy="27.5" r="5" />
        <path d="M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" />
      </g>
      <ellipse cx="27" cy="40" rx="2.6" ry="3.6" fill="var(--ground)" />
      <ellipse cx="37" cy="40" rx="2.6" ry="3.6" fill="var(--ground)" />
    </svg>
  );
}
