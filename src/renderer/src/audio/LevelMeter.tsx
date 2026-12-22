/** A small equalizer-style level meter. Animates only when active and not muted. */
export function LevelMeter({
  active,
  muted,
  label,
  compact = false,
}: {
  readonly active: boolean;
  readonly muted: boolean;
  readonly label: string;
  readonly compact?: boolean | undefined;
}) {
  const live = active && !muted;
  return (
    <span
      className={`audio-meter${compact ? " compact" : ""}${live ? " active" : ""}${muted ? " muted" : ""}`}
      role="img"
      aria-label={muted ? `${label}, muted` : live ? `${label}, active` : `${label}, quiet`}
    >
      <span className="audio-meter-bar" />
      <span className="audio-meter-bar" />
      <span className="audio-meter-bar" />
      <span className="audio-meter-bar" />
    </span>
  );
}
