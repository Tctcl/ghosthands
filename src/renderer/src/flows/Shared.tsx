import type { ReactNode } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import {
  ALWAYS_ON,
  OLD_PAGE_TEXT,
  buildRounds,
  describeEvent,
  roundOf,
  roundPicture,
  type EventDetails as EventDetailsModel,
  type PhoneMarker,
  type RoundInfo,
} from "../../../shared/flows/viewer.js";
import type { PictureLookup } from "./useFlowRuns";

export function PieceIcon({ piece, size = 18 }: { readonly piece: string; readonly size?: number }) {
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  let content: ReactNode;
  switch (piece) {
    case "first_that_works":
      content = (
        <>
          <path d="M6 3v18" {...stroke} />
          <path d="M6 11h5a5 5 0 0 0 5-5V3" {...stroke} />
          <path d="M6 11h5a5 5 0 0 1 5 5v5" {...stroke} />
          <circle cx="6" cy="3" r="1.2" fill="currentColor" />
          <circle cx="16" cy="3" r="1.2" fill="currentColor" />
          <circle cx="16" cy="21" r="1.2" fill="currentColor" />
        </>
      );
      break;
    case "replay":
      content = (
        <>
          <path d="M4 12a8 8 0 1 0 2.4-5.7" {...stroke} />
          <path d="M4 4v4.6h4.6" {...stroke} />
          <path d="M12 8.2v4.2l2.8 1.6" {...stroke} />
        </>
      );
      break;
    case "repeat":
      content = (
        <>
          <path d="M5 10a5 5 0 0 1 5-5h8" {...stroke} />
          <path d="M15 2l3 3-3 3" {...stroke} />
          <path d="M19 14a5 5 0 0 1-5 5H6" {...stroke} />
          <path d="M9 22l-3-3 3-3" {...stroke} />
        </>
      );
      break;
    case "read_screen":
      content = (
        <>
          <path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6z" {...stroke} />
          <circle cx="12" cy="12" r="2.6" {...stroke} />
        </>
      );
      break;
    case "check_done":
      content = (
        <>
          <circle cx="12" cy="12" r="9" {...stroke} />
          <path d="M8 12.4l2.8 2.8L16.2 9.6" {...stroke} />
        </>
      );
      break;
    case "list_choices":
      content = (
        <>
          <path d="M8.5 6h11M8.5 12h11M8.5 18h11" {...stroke} />
          <circle cx="4" cy="6" r="1.1" fill="currentColor" />
          <circle cx="4" cy="12" r="1.1" fill="currentColor" />
          <circle cx="4" cy="18" r="1.1" fill="currentColor" />
        </>
      );
      break;
    case "decision_model":
      content = <path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12l1-8z" {...stroke} />;
      break;
    case "chat_model":
      content = (
        <>
          <path d="M20 13.5a2.5 2.5 0 0 1-2.5 2.5H10l-5.5 4V6.5A2.5 2.5 0 0 1 7 4h10.5A2.5 2.5 0 0 1 20 6.5v7z" {...stroke} />
          <path d="M8.5 9h7" {...stroke} />
          <path d="M8.5 12.5h4.5" {...stroke} />
        </>
      );
      break;
    case "act":
      content = (
        <>
          <circle cx="12" cy="12" r="3" {...stroke} />
          <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" {...stroke} />
        </>
      );
      break;
    case "hand_back":
      content = (
        <>
          <circle cx="9" cy="8" r="3" {...stroke} />
          <path d="M3.5 20a5.5 5.5 0 0 1 11 0" {...stroke} />
          <path d="M17 9h4.5" {...stroke} />
          <path d="M19.5 6.5L22 9l-2.5 2.5" {...stroke} />
        </>
      );
      break;
    default:
      content = <circle cx="12" cy="12" r="7" {...stroke} />;
  }
  return (
    <svg className="fr-piece-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {content}
    </svg>
  );
}

export function AlwaysOnBase({
  compact = false,
  overlay = false,
}: {
  readonly compact?: boolean;
  readonly overlay?: boolean;
}) {
  const className = ["fr-always", compact ? "fr-always-compact" : "", overlay ? "fr-always-overlay" : ""]
    .filter((value) => value !== "")
    .join(" ");
  return (
    <div className={className} aria-label="Always on safety parts, fixed under every flow">
      <div className="fr-always-head">
        <span className="fr-always-title">Always on</span>
        {!compact && <span className="fr-always-note">Under every flow. No flow can remove these.</span>}
      </div>
      <div className="fr-always-chips">
        {ALWAYS_ON.map((name) => (
          <span key={name} className="fr-always-chip">
            {name}
          </span>
        ))}
      </div>
      {!compact && <p className="fr-always-note fr-always-foot">Not part of these runs, so they did not run here.</p>}
    </div>
  );
}

export function PhonePicture({
  run,
  rounds,
  round,
  selectedIndex,
  pictures,
  highlightChoice,
}: {
  readonly run: Recording;
  readonly rounds: readonly RoundInfo[];
  readonly round: RoundInfo | undefined;
  readonly selectedIndex: number;
  readonly pictures: { readonly get: (name: string) => PictureLookup };
  readonly highlightChoice: number | undefined;
}) {
  const event = run.events[selectedIndex];
  if (round === undefined) {
    return <p className="fr-muted fr-phone-empty">No picture was recorded for this event.</p>;
  }
  const main = roundPicture(round);
  const prevRound = round.prev === undefined ? undefined : roundOf(rounds, round.prev);
  const prevPicture = prevRound === undefined ? undefined : roundPicture(prevRound);
  const showPrev = event?.piece === "read_screen" && prevPicture !== undefined;
  if (main === undefined) {
    return (
      <div className="fr-phone-wrap">
        <div className="fr-phone-head">
          <span className="fr-label">Round {round.round} of {rounds.length}</span>
          {round.oldPage && <span className="fr-chip warn">Old page</span>}
        </div>
        <p className="fr-phone-empty fr-muted">No picture was recorded for this round.</p>
      </div>
    );
  }
  const markers = phoneMarkersFor(run, selectedIndex);
  const visibleMarkers: readonly PhoneMarker[] = highlightChoice === undefined
    ? markers
    : markers.map((marker) => ({
        ...marker,
        highlighted: marker.number === highlightChoice || marker.highlighted,
      }));
  return (
    <div className={`fr-phone-wrap${showPrev ? " has-compare" : ""}`}>
      <div className="fr-phone-head">
        <span className="fr-label">Round {round.round} of {rounds.length}</span>
        <span className="fr-phone-pic">{main.picture}</span>
        {round.oldPage && (
          <span className="fr-chip warn" title={OLD_PAGE_TEXT}>
            Old page
          </span>
        )}
      </div>
      <div className="fr-phone-col">
        {showPrev && prevPicture !== undefined && (
          <div className="fr-thumb-col">
            <div className={`fr-pic-label${prevRound?.oldPage === true ? " is-old" : ""}`}>
              Before · round {prevRound?.round ?? ""}
            </div>
            <Frame picture={prevPicture.picture} alt={`Old screen picture from round ${prevRound?.round ?? ""}`} pictures={pictures} small stale={prevRound?.oldPage === true} />
          </div>
        )}
        <div className="fr-main-col">
          {showPrev && <div className="fr-pic-label">Now · round {round.round}</div>}
          <div className="fr-frame-slot">
            <div className={`fr-phone-frame main${round.oldPage ? " stale" : ""}`}>
              <PictureImage picture={main.picture} alt={`Screen picture for round ${round.round}: ${main.picture}`} pictures={pictures} />
              <div className="fr-marker-layer">
                {visibleMarkers.map((marker, index) => (
                  <Marker key={`${marker.label}-${index}`} marker={marker} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      {round.oldPage && (
        <p className="fr-stale-foot">This is the old page. Round {round.round} made its choices on it.</p>
      )}
      {!round.oldPage && showPrev && (
        <p className="fr-phone-foot">Before: round {prevRound?.round ?? ""} on the left. Now: round {round.round} on the right.</p>
      )}
    </div>
  );
}

function phoneMarkersFor(run: Recording, selectedIndex: number): readonly PhoneMarker[] {
  return describeEvent(run, selectedIndex).markers;
}

function Marker({ marker }: { readonly marker: PhoneMarker }) {
  const classes = [
    "fr-marker",
    `fr-marker-${marker.variant}`,
    marker.highlighted ? "is-highlighted" : "is-dim",
  ].join(" ");
  const label = marker.variant === "pick" ? `#${marker.label}` : marker.label;
  return (
    <span
      className={classes}
      style={{ left: `${marker.xPercent}%`, top: `${marker.yPercent}%` }}
      title={label}
    >
      <span className="fr-marker-ring" aria-hidden="true" />
      <span className="fr-marker-tag">{label}</span>
    </span>
  );
}

function Frame({
  picture,
  alt,
  pictures,
  small = false,
  stale = false,
}: {
  readonly picture: string;
  readonly alt: string;
  readonly pictures: { readonly get: (name: string) => PictureLookup };
  readonly small?: boolean;
  readonly stale?: boolean;
}) {
  return (
    <div className={`fr-phone-frame${small ? " small" : ""}${stale ? " stale" : ""}`}>
      <PictureImage picture={picture} alt={alt} pictures={pictures} />
    </div>
  );
}

function PictureImage({
  picture,
  alt,
  pictures,
}: {
  readonly picture: string;
  readonly alt: string;
  readonly pictures: { readonly get: (name: string) => PictureLookup };
}) {
  const state = pictures.get(picture);
  if (state.kind === "ready" && state.url !== undefined) {
    return <img src={state.url} alt={alt} draggable={false} />;
  }
  if (state.kind === "error") {
    return <p className="fr-picture-error" role="alert">{state.message}</p>;
  }
  return <p className="fr-picture-loading fr-muted">Reading the picture.</p>;
}

export function EventDetails({
  run,
  selectedIndex,
  highlightChoice,
  onHighlightChoice,
  pinnedChoice,
  onPinChoice,
}: {
  readonly run: Recording;
  readonly selectedIndex: number;
  readonly highlightChoice: number | undefined;
  readonly onHighlightChoice: (number: number | undefined) => void;
  readonly pinnedChoice: number | undefined;
  readonly onPinChoice: (number: number | undefined) => void;
}) {
  const details = describeEvent(run, selectedIndex);
  const event = run.events[selectedIndex];
  if (event === undefined) return <p className="fr-muted">This run has no events.</p>;
  const rounds = buildRounds(run);
  const round = roundOf(rounds, event.round);
  return (
    <div className="fr-details">
      {round?.oldPage === true && (
        <div className="fr-old-warning" role="note">
          <span className="fr-old-warning-title">Old page · round {event.round}</span>
          <span>{OLD_PAGE_TEXT}</span>
        </div>
      )}
      {details.lead !== undefined && <p className="fr-detail-lead">{details.lead}</p>}
      <Facts facts={details.facts} />
      {details.verdict !== undefined && (
        <div className={`fr-verdict${details.verdict.met ? " yes" : " no"}`}>
          <span>{details.verdict.text}</span>
          <small>{details.verdict.status}</small>
        </div>
      )}
      {details.texts.length > 0 && (
        <>
          <h3 className="fr-detail-h">Text on screen</h3>
          <ul className="fr-text-list">
            {details.texts.map((text, index) => (
              <li key={`${index}-${text}`}>{text}</li>
            ))}
          </ul>
        </>
      )}
      {details.piece === "read_screen" && details.texts.length === 0 && (
        <p className="fr-detail-note">No text came back for this read.</p>
      )}
      {details.choices.length > 0 && (
        <div className="fr-choice-list">
          {details.choices.map((choice) => {
            const hasPoint = choice.x !== undefined && choice.y !== undefined;
            const classes = `fr-choice-row${choice.picked ? " is-picked" : ""}${choice.tapped ? " is-chosen" : ""}${highlightChoice === choice.number ? " is-marked" : ""}`;
            const content = (
              <>
                <span className="fr-choice-num">{choice.number}</span>
                <span className="fr-choice-text" title={choice.raw}>
                  {choice.text}
                </span>
                {(choice.picked || choice.tapped) && (
                  <span className="fr-choice-tag">{choice.picked ? "chosen" : "tapped"}</span>
                )}
                {hasPoint && <span className="fr-choice-mark" aria-hidden="true" />}
              </>
            );
            if (!hasPoint) {
              return (
                <div key={choice.number} className={classes} title={choice.raw}>
                  {content}
                </div>
              );
            }
            return (
              <button
                key={choice.number}
                type="button"
                className={classes}
                title={choice.raw}
                aria-label={`Choice ${choice.number}: ${choice.text}. Mark point on screen.`}
                aria-pressed={pinnedChoice === choice.number}
                onMouseEnter={() => onHighlightChoice(choice.number)}
                onMouseLeave={() => onHighlightChoice(undefined)}
                onFocus={() => onHighlightChoice(choice.number)}
                onBlur={() => onHighlightChoice(undefined)}
                onClick={() => onPinChoice(pinnedChoice === choice.number ? undefined : choice.number)}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
      {details.leftOut !== undefined && details.leftOut.length > 0 && (
        <>
          <h3 className="fr-detail-h">Left out ({details.leftOut.length})</h3>
          <div className="fr-left-out">
            {details.leftOut.map((item, index) => (
              <div key={`${index}-${item.raw}`} className="fr-left-out-row">
                <span className="fr-left-out-text" title={item.raw}>
                  {item.text}
                </span>
                <span className="fr-left-out-why">{item.reason}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {details.decision !== undefined && (
        <DecisionDetails details={details} />
      )}
      {details.piece === "chat_model" && details.picked !== undefined && (
        <div className="fr-picked-choice">
          <span className="fr-choice-num">{details.picked.number}</span>
          <span title={details.picked.raw}>{details.picked.text}</span>
        </div>
      )}
      {details.action !== undefined && (
        <div className="fr-action-text" title={details.action.raw}>
          <span className="fr-act-kind">{details.action.kind}</span>
          {details.action.clean}
        </div>
      )}
      {details.note !== undefined && <p className="fr-detail-note">{details.note}</p>}
    </div>
  );
}

function DecisionDetails({ details }: { readonly details: EventDetailsModel }) {
  const decision = details.decision;
  if (decision === undefined) return null;
  return (
    <>
      <div className={`fr-pick-summary${decision.unsure ? " unsure" : ""}`}>{decision.summary}</div>
      <div className="fr-prob-key">
        <span>Probability by choice</span>
        <span className="fr-prob-key-item">
          <span className="fr-need-sample" aria-hidden="true" />
          Needs {decision.needsPercent}
        </span>
      </div>
      <div className="fr-prob-rows">
        {decision.top.map((entry) => (
          <div key={entry.number} className={`fr-prob-row${entry.chosen ? " is-pick" : ""}`} title={entry.raw}>
            <div className="fr-prob-choice">
              <span className="fr-choice-num">{entry.number}</span>
              <span className="fr-choice-text">{entry.text}</span>
            </div>
            <div className="fr-bar-cell">
              <div className="fr-bar-track">
                <div className="fr-bar-fill" style={{ width: `${Math.max(0, Math.min(100, entry.probability * 100))}%` }} />
              </div>
              <div className="fr-bar-need" style={{ left: `${Math.max(0, Math.min(100, decision.needs * 100))}%` }} />
            </div>
            <div className="fr-prob-pct">{entry.percent}</div>
          </div>
        ))}
      </div>
    </>
  );
}

export function Facts({ facts }: { readonly facts: EventDetailsModel["facts"] }) {
  return (
    <div className="fr-facts">
      {facts.map((item) => (
        <div key={`${item.label}-${item.value}`} className={`fr-fact${item.warn ? " warn" : ""}`}>
          <span className="fr-fact-k">{item.label}</span>
          <span className="fr-fact-v">{item.value}</span>
        </div>
      ))}
    </div>
  );
}


