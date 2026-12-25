import type { ReactNode } from "react";
import type { CursorFace, CursorHat, CursorLook } from "../../shared/cursors.js";

function hatShape(hat: CursorHat): ReactNode {
  switch (hat) {
    case "none":
      return null;
    case "crown":
      return <path d="M33 21V8l5 5 5-8 5 8 5-5v13z" fill="var(--agent-2)" />;
    case "party":
      return (
        <>
          <path d="M34 21L43 1l9 20z" fill="var(--agent-3)" />
          <path d="M39 10l8 2M36.5 16l13 3" fill="none" />
          <circle cx="43" cy="1" r="3" fill="var(--agent-2)" />
        </>
      );
    case "bow":
      return (
        <>
          <path d="M43 17L33 10v14zM43 17l10-7v14z" fill="var(--agent-3)" />
          <circle cx="43" cy="17" r="3" fill="var(--agent-3)" />
        </>
      );
    case "flower":
      return (
        <>
          {[0, 72, 144, 216, 288].map((turn) => (
            <circle key={turn} cx="43" cy="10.5" r="4.5" transform={`rotate(${turn} 43 16)`} fill="var(--agent-4)" />
          ))}
          <circle cx="43" cy="16" r="3.5" fill="var(--agent-2)" />
        </>
      );
    case "halo":
      return (
        <>
          <ellipse cx="43" cy="10" rx="10" ry="4" fill="none" strokeWidth="6" />
          <ellipse cx="43" cy="10" rx="10" ry="4" fill="none" style={{ stroke: "var(--agent-2)" }} strokeWidth="3" />
        </>
      );
    case "top_hat":
      return <path d="M31 21h24v-4h-5V4H36v13h-5z" fill="var(--agent-5)" />;
  }
}

function eyes(face: CursorFace): ReactNode {
  switch (face) {
    case "normal":
      return (
        <g className="blink">
          <ellipse cx="27" cy="40" rx="2.6" ry="3.6" />
          <ellipse cx="37" cy="40" rx="2.6" ry="3.6" />
        </g>
      );
    case "happy":
      return <path className="line" d="M23.5 41.500q3.5-5 7 0M33.5 41.500q3.5-5 7 0" />;
    case "sleepy":
      return <path className="line" d="M23.5 40q3.5 3.5 7 0M33.5 40q3.5 3.5 7 0" />;
    case "wink":
      return (
        <>
          <ellipse cx="27" cy="40" rx="2.6" ry="3.6" />
          <path className="line" d="M33.5 41.500q3.5-5 7 0" />
        </>
      );
    case "love":
      return (
        <path d="M27 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700zM37 44.500l-4.2-4.300a2.5 2.5 0 0 1 4.2-2.7 2.5 2.5 0 0 1 4.2 2.700z" />
      );
    case "cool":
      return <path d="M20.5 36.500h23v3a4.7 4.7 0 0 1-9.5 1h-4a4.7 4.7 0 0 1-9.5-1z" />;
  }
}

const GHOST = (
  <>
    <rect x="20" y="5" width="10" height="30" rx="5" />
    <circle cx="37.5" cy="22.5" r="5.5" />
    <circle cx="46" cy="27.5" r="5" />
    <path d="M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" />
  </>
);

/** The Ghosthands mark as an agent's cursor, with the hat and face the agent picked. The finger that points stays free. */
export function CursorMark({ slot, look }: { slot: number; look: CursorLook }) {
  return (
    <svg className="agent-mark" viewBox="10 1 45 61" aria-hidden="true">
      <g className="outline">{GHOST}</g>
      <g style={{ fill: `var(--agent-${slot})` }}>{GHOST}</g>
      <g className="eyes">{eyes(look.face)}</g>
      {look.hat !== "none" && <g className="hat">{hatShape(look.hat)}</g>}
    </svg>
  );
}
