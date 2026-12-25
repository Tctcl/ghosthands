import { useEffect, useState } from "react";
import type { HelperCard, HelperStatus } from "../../../shared/helpers.js";
import { Icon } from "../Icons";
import { HelperBoard } from "./HelperBoard";
import { HelperEngine } from "./HelperEngine";
import "./helpers.css";

const STATUS: Readonly<Record<HelperStatus, string>> = {
  checking: "Checking",
  playing: "Playing",
  waiting: "Waiting",
  ready: "Ready",
  unsure: "Unsure",
  stopped: "Stopped",
  done: "Finished",
};

/** Helpers and what each one does, kept up to date by the main process. */
export function useHelpers(): { readonly cards: readonly HelperCard[]; readonly waiting: number } {
  const [cards, setCards] = useState<readonly HelperCard[]>([]);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    let active = true;
    void window.ghosthands.agentsState().then(
      (state) => {
        if (!active) return;
        setCards(state.helpers ?? []);
        setWaiting(state.helpersWaiting ?? 0);
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "state") {
        setCards(event.state.helpers ?? []);
        setWaiting(event.state.helpersWaiting ?? 0);
      }
      if (event.kind === "helpers") {
        setCards(event.cards);
        setWaiting(event.waiting);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return { cards, waiting };
}

function CardBody({ card, onOpen }: { readonly card: HelperCard; readonly onOpen?: (() => void) | undefined }) {
  return (
    <>
      <p className="helper-status" data-status={card.status} role="status">
        <span className="helper-dot" aria-hidden="true" />
        <strong>{STATUS[card.status]}</strong>
        <span className="helper-message">{card.message}</span>
      </p>
      {card.board !== undefined &&
        (onOpen === undefined ? (
          <HelperBoard board={card.board} />
        ) : (
          <button type="button" className="helper-open" aria-label="Show the board large" title="Show the board large" onClick={onOpen}>
            <HelperBoard board={card.board} />
          </button>
        ))}
      {card.grid !== undefined && (
        <table className="helper-grid" aria-label={`${card.title}, as the helper reads it`}>
          <tbody>
            {card.grid.map((row, y) => (
              <tr key={y}>
                {row.map((cell, x) => (
                  <td key={x}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="helper-details">
        {card.warning !== undefined && (
          <p key={card.warning} className="helper-warning" role="status">
            <Icon name="shield" size="sm" />
            <span>{card.warning}</span>
          </p>
        )}
        <dl className="helper-facts">
          {card.facts.map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {card.caught.length > 0 && (
          <div className="helper-caught">
            <h4>Held back in this game</h4>
            <ul>
              {card.caught.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {card.work !== undefined && <HelperEngine work={card.work} />}
    </>
  );
}

function CardTitle({ card }: { readonly card: HelperCard }) {
  return (
    <>
      <h3 className="helper-title">
        <Icon name={card.madeBy === undefined ? "chess" : "layers"} size="sm" />
        {card.title} helper
      </h3>
      <p className="helper-who">
        <span style={{ color: `var(--agent-${card.slot})` }}>{card.agentName}</span> in {card.app} on {card.deviceName}
        {card.madeBy !== undefined && <>. Written by {card.madeBy}, allowed by you.</>}
      </p>
    </>
  );
}

function LargeCard({ card, onClose }: { readonly card: HelperCard; readonly onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Tab") event.preventDefault();
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);
  return (
    <div
      className="dialog-backdrop helper-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog helper-large" role="dialog" aria-modal="true" aria-label={`${card.title} helper`}>
        <button type="button" className="icon-btn helper-close" aria-label="Close the large view" autoFocus onClick={onClose}>
          <Icon name="x" size="sm" />
        </button>
        <CardTitle card={card} />
        <CardBody card={card} />
      </div>
    </div>
  );
}

/** The second column of the activity sidebar: what Ghosthands does by itself for the agents. */
export function HelperColumn({ cards }: { readonly cards: readonly HelperCard[] }) {
  const [large, setLarge] = useState<string>();
  const opened = cards.find(({ id }) => id === large);
  return (
    <section className="helper-column" aria-label="Helpers">
      <h2 className="timeline-title helper-heading">Helpers</h2>
      {cards.map((card) => (
        <article key={card.id} className="helper-card" data-status={card.status}>
          <CardTitle card={card} />
          <CardBody card={card} onOpen={() => setLarge(card.id)} />
        </article>
      ))}
      {opened !== undefined && <LargeCard card={opened} onClose={() => setLarge(undefined)} />}
    </section>
  );
}
