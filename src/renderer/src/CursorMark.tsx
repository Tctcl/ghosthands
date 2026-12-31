import type { ReactNode } from "react";
import {
  CURSOR_FACE_SHAPES,
  CURSOR_HAT_SHAPES,
  CURSOR_VIEWBOX,
  GHOST_SHAPES,
  type CursorShape,
  type CursorShapePaint,
} from "../../shared/cursor-shape.js";
import type { CursorLook } from "../../shared/cursors.js";

function paint(color: CursorShapePaint | undefined): string | undefined {
  if (color === undefined) return undefined;
  if (color === "none") return "none";
  if (color === "ink") return "var(--on-agent)";
  return `var(--agent-${color.slot})`;
}

function drawShape(shape: CursorShape, key: number): ReactNode {
  if (shape.kind === "group") {
    return (
      <g key={key} className={shape.className}>
        {shape.children.map(drawShape)}
      </g>
    );
  }
  const common = {
    key,
    className: shape.className,
    fill: paint(shape.fill),
    stroke: paint(shape.stroke),
    strokeWidth: shape.strokeWidth,
    strokeLinecap: shape.strokeLinecap,
    strokeLinejoin: shape.strokeLinejoin,
    transform: shape.transform,
  };
  switch (shape.kind) {
    case "path":
      return <path {...common} d={shape.d} />;
    case "rect":
      return <rect {...common} x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} />;
    case "circle":
      return <circle {...common} cx={shape.cx} cy={shape.cy} r={shape.r} />;
    case "ellipse":
      return <ellipse {...common} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} />;
  }
}

/** The Ghosthands mark as an agent's cursor, with the hat and face the agent picked. The finger that points stays free. */
export function CursorMark({ slot, look }: { slot: number; look: CursorLook }) {
  return (
    <svg className="agent-mark" viewBox={CURSOR_VIEWBOX} aria-hidden="true">
      <g className="outline">{GHOST_SHAPES.map(drawShape)}</g>
      <g style={{ fill: `var(--agent-${slot})` }}>{GHOST_SHAPES.map(drawShape)}</g>
      <g className="eyes">{CURSOR_FACE_SHAPES[look.face].map(drawShape)}</g>
      {look.hat !== "none" && <g className="hat">{CURSOR_HAT_SHAPES[look.hat].map(drawShape)}</g>}
    </svg>
  );
}
