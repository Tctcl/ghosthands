import { useState, type ReactNode } from "react";
import type { HelperArrow, HelperCard } from "../../../shared/helpers.js";
import { placeOf, trackPieces } from "./pieces";

type Board = NonNullable<HelperCard["board"]>;

/** Ghosthands' own simple pieces, drawn in a box of 40 by 40. */
function shape(kind: string): ReactNode {
  const base = <path d="M10 35h20v-3.5H10z" />;
  switch (kind) {
    case "p":
      return <><path d="M14 31.5c0-6 3-8 3.5-12h5c.5 4 3.5 6 3.5 12z" /><circle cx="20" cy="14.5" r="5.5" />{base}</>;
    case "n":
      return <><path d="M13 31.5c0-7 6-8.5 6-13l-5.5 3.5-3.5-3.5 6-8 1.5-4.5 3.5 3.5c6 1.5 9 7 9 13.5v8.5z" /><circle className="hb-mark" cx="19.5" cy="13.5" r="1.1" />{base}</>;
    case "b":
      return <><path d="M14.5 31.5l2-6c-4-4-3-10 3.5-15.5 6.5 5.5 7.5 11.5 3.5 15.5l2 6z" /><circle cx="20" cy="8" r="2.3" /><path className="hb-mark" d="M20 15v7M16.5 18.5h7" />{base}</>;
    case "r":
      return <><path d="M13 31.5l1.5-14.5-3-2.5V7.5h4v3h2.5v-3h4v3h2.5v-3h4v7l-3 2.5 1.5 14.5z" />{base}</>;
    case "q":
      return <><path d="M12.5 31.5L8 14l6.5 6L15.5 9.5 20 18l4.5-8.5L25.5 20l6.5-6-4.5 17.5z" /><circle cx="8" cy="12" r="1.9" /><circle cx="15.5" cy="7.5" r="1.9" /><circle cx="24.5" cy="7.5" r="1.9" /><circle cx="32" cy="12" r="1.9" />{base}</>;
    default:
      return <><path d="M13 31.5C6 23 10 15.5 15.5 15.5c2 0 3.5 1 4.5 2.5 1-1.5 2.5-2.5 4.5-2.5C30 15.5 34 23 27 31.5z" /><path d="M18.7 16.5v-5h-3V9h3V6h2.6v3h3v2.5h-3v5z" />{base}</>;
  }
}

function Arrow({ arrow, turned }: { readonly arrow: HelperArrow; readonly turned: boolean }) {
  const from = placeOf(arrow.from, turned);
  const to = placeOf(arrow.to, turned);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy);
  if (length === 0) return null;
  const [ux, uy] = [dx / length, dy / length];
  const tip = { x: to.x + 0.5 - ux * 0.12, y: to.y + 0.5 - uy * 0.12 };
  const neck = { x: tip.x - ux * 0.38, y: tip.y - uy * 0.38 };
  const head = `${tip.x},${tip.y} ${neck.x - uy * 0.24},${neck.y + ux * 0.24} ${neck.x + uy * 0.24},${neck.y - ux * 0.24}`;
  return (
    <g className={`hb-arrow ${arrow.kind}`}>
      <line x1={from.x + 0.5 + ux * 0.25} y1={from.y + 0.5 + uy * 0.25} x2={neck.x} y2={neck.y} pathLength={1} />
      <polygon points={head} />
    </g>
  );
}

/** The board as the helper has it. It is drawn from the helper's data, not from the phone's picture. */
export function HelperBoard({ board }: { readonly board: Board }) {
  const [drawn, setDrawn] = useState(() => ({ pieces: board.pieces, tracked: trackPieces([], board.pieces) }));
  if (drawn.pieces !== board.pieces) setDrawn({ pieces: board.pieces, tracked: trackPieces(drawn.tracked, board.pieces) });
  const last = board.arrows.filter(({ kind }) => kind === "last").flatMap(({ from, to }) => [from, to]);
  return (
    <svg className="helper-board" viewBox="0 0 8 8" aria-hidden="true">
      {Array.from({ length: 64 }, (_, square) => {
        const { x, y } = placeOf(square, board.turned);
        const tone = (x + y) % 2 === 0 ? "hb-light" : "hb-dark";
        return <rect key={square} className={last.includes(square) ? `${tone} is-last` : tone} x={x} y={y} width={1} height={1} />;
      })}
      {drawn.tracked.map(({ id, letter, square }) => {
        const { x, y } = placeOf(square, board.turned);
        return (
          <g key={id} className={letter === letter.toUpperCase() ? "hb-piece white" : "hb-piece black"} style={{ transform: `translate(${x}px, ${y}px)` }}>
            <g transform="scale(0.025)">{shape(letter.toLowerCase())}</g>
          </g>
        );
      })}
      {board.arrows
        .filter(({ kind }) => kind !== "last")
        .map((arrow) => (
          <Arrow key={`${arrow.kind} ${arrow.from} ${arrow.to}`} arrow={arrow} turned={board.turned} />
        ))}
    </svg>
  );
}
