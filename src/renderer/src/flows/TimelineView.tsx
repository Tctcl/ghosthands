import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Recording } from "../../../shared/flows/recording.js";
import {
  PLAYBACK_SPEEDS,
  ZOOM_MAX_EXP,
  buildRounds,
  describeRoundStory,
  eventStatus,
  eventStatusWord,
  flowPath,
  formatDuration,
  formatSeconds,
  layoutTimeline,
  pieceColor,
  roundOf,
  scrollOffsetToShow,
  timelineTracks,
  zoomFactor,
  type StorySection,
} from "../../../shared/flows/viewer.js";
import { AlwaysOnBase, PhonePicture } from "./Shared";
import type { RunPictures } from "./useFlowRuns";
import type { PlaybackController } from "./useFlowPlayback";
import { useElementSize } from "./useElementSize";

const SECTION_NUMBERS: Readonly<Record<StorySection["id"], number>> = {

  seen: 1,
  choices: 2,
  models: 3,
  done: 4,
  changed: 5,
};

export function TimelineView({
  run,
  playback,
  pictures,
  highlightChoice,
  onHighlightChoice,
}: {
  readonly run: Recording;
  readonly playback: PlaybackController;
  readonly pictures: RunPictures;
  readonly highlightChoice: number | undefined;
  readonly onHighlightChoice: (number: number | undefined) => void;
}) {
  const rounds = useMemo(() => buildRounds(run), [run]);
  const tracks = useMemo(() => timelineTracks(run), [run]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const decisionScrollRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(scrollRef);
  const [zoomExp, setZoomExp] = useState(0);
  const layout = useMemo(
    () => layoutTimeline(run, rounds, Math.max(80, size.width), zoomExp),
    [run, rounds, size.width, zoomExp],
  );
  const selected = run.events[playback.eventIndex];
  const round = selected === undefined ? rounds[0] : roundOf(rounds, selected.round);
  const story = selected === undefined ? undefined : describeRoundStory(run, selected.round, playback.eventIndex);
  const path = selected === undefined ? [] : flowPath(run.flow, selected.node);
  const status = selected === undefined ? undefined : eventStatus(selected);
  const nodesById = useMemo(() => {
    const map = new Map<string, string>();
    const walk = (node: typeof run.flow.root): void => {
      map.set(node.id, node.title);
      for (const child of node.children ?? []) walk(child);
    };
    walk(run.flow.root);
    return map;
  }, [run]);

  useEffect(() => {
    if (selected === undefined) return;
    const scroll = decisionScrollRef.current;
    if (scroll === null) return;
    const current = scroll.querySelector<HTMLElement>(".fr-story-section.is-current");
    if (current === null) return;
    const view = scroll.getBoundingClientRect();
    const card = current.getBoundingClientRect();
    const offset = scrollOffsetToShow(view.top, view.bottom, card.top, card.bottom);
    if (offset === 0) return;
    const reduced =
      document.documentElement.dataset.motion === "reduced" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroll.scrollTo({
      top: Math.max(0, scroll.scrollTop + offset),
      behavior: reduced ? "auto" : "smooth",
    });
  }, [selected]);

  const startScrub = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest("button") !== null) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const pxPerMs = layout.pxPerMs;
    const scrub = (clientX: number): void => {
      playback.scrubToTime((clientX - rect.left) / pxPerMs);
    };
    scrub(event.clientX);
    const onMove = (move: PointerEvent): void => scrub(move.clientX);
    const onUp = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const total = run.result.took_ms > 0 ? run.result.took_ms : 1;
  const playheadLeft = Math.max(0, Math.min(layout.innerWidth - 2, playback.playTime * layout.pxPerMs));
  const zoomLabel = zoomExp === 0 ? "Fit" : `${zoomFactor(zoomExp).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}×`;
  const selectedRoundNo = selected?.round;

  return (
    <div className="fr-timeline-view">
      <div className="fr-tl-workspace">
        <section className="fr-tl-stage" aria-label="Selected event">
          <div className="fr-tl-phone">
            <PhonePicture
              run={run}
              rounds={rounds}
              round={round}
              selectedIndex={playback.eventIndex}
              pictures={pictures}
              highlightChoice={highlightChoice}
            />
          </div>
          <div className="fr-tl-decision">
            {selected === undefined || story === undefined || round === undefined ? (
              <p className="fr-muted fr-empty-note">This run has no events.</p>
            ) : (
              <>
                <div className="fr-decision-head">
                  <div className="fr-decision-crumb">
                    <span className="fr-label">Round {round.round} of {rounds.length}</span>
                    {path.length > 1 && (
                      <span className="fr-crumb-meta">
                        {path
                          .slice(1, -1)
                          .map((node) => node.title)
                          .join(" › ")}
                        {path.length > 2 ? " ›" : ""}
                      </span>
                    )}
                    <span className="fr-crumb-meta">{nodesById.get(selected.node) ?? selected.node}</span>
                  </div>
                  <div className="fr-decision-title-row">
                    <h2 className="fr-decision-title">{nodesById.get(selected.node) ?? selected.node}</h2>
                    <span className="fr-crumb-meta">
                      event {playback.eventIndex + 1} of {run.events.length} · at {formatSeconds(selected.at_ms)} · took{" "}
                      {formatDuration(selected.took_ms)}
                    </span>
                    <div className="fr-decision-chips">
                      {status !== undefined && (
                        <span className={`fr-chip ${status.tone === "good" ? "good" : status.tone === "warn" ? "warn" : ""}`}>
                          {status.text}
                        </span>
                      )}
                      {round.oldPage && <span className="fr-chip warn">Old page</span>}
                    </div>
                  </div>
                  {story.stale && (
                    <div className="fr-stale-banner" role="note">
                      <span className="fr-stale-tag">Old page read · round {round.round}</span>
                      <p>{story.staleText}</p>
                    </div>
                  )}
                </div>
                <div className="fr-decision-scroll" ref={decisionScrollRef}>
                  <div className="fr-story">
                    {story.sections.map((section) => (
                      <StorySectionView
                        key={section.id}
                        section={section}
                        run={run}
                        selectedIndex={playback.eventIndex}
                        onHighlightChoice={onHighlightChoice}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="fr-tl-always">
        <AlwaysOnBase compact />
      </div>

      <section className="fr-timeline" aria-label="Timeline">
        <div className="fr-timeline-toolbar">
          <div className="fr-tb-group">
            <button type="button" className="fr-btn primary" onClick={playback.togglePlay}>
              {playback.playing ? "Pause" : "Play"}
            </button>
            <span className="fr-time-readout">
              {formatSeconds(Math.max(0, Math.min(total, playback.playTime)))} / {formatSeconds(total)}
            </span>
          </div>
          <div className="fr-tb-group" role="group" aria-label="Playback speed">
            <span className="fr-label">Speed</span>
            <div className="fr-seg">
              {PLAYBACK_SPEEDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className="fr-seg-btn"
                  aria-label={`${value} times speed`}
                  aria-pressed={playback.speed === value}
                  onClick={() => playback.setSpeed(value)}
                >
                  {value}×
                </button>
              ))}
            </div>
          </div>
          <div className="fr-tb-group" role="group" aria-label="Timeline zoom">
            <span className="fr-label">Zoom</span>
            <button
              type="button"
              className="fr-btn icon"
              aria-label="Zoom out timeline"
              disabled={zoomExp <= 0}
              onClick={() => setZoomExp((value) => Math.max(0, value - 1))}
            >
              −
            </button>
            <span className="fr-zoom-readout">{zoomLabel}</span>
            <button
              type="button"
              className="fr-btn icon"
              aria-label="Zoom in timeline"
              disabled={zoomExp >= ZOOM_MAX_EXP}
              onClick={() => setZoomExp((value) => Math.min(ZOOM_MAX_EXP, value + 1))}
            >
              +
            </button>
          </div>
          {layout.hasStale && (
            <div className="fr-tb-group fr-tb-legend">
              <span className="fr-swatch stale-swatch" aria-hidden="true" />
              <span>Old page read</span>
            </div>
          )}
          <div className="fr-tb-group fr-tb-keys" aria-hidden="true">
            <span className="fr-hint">← → events · Space play · ↑ ↓ runs</span>
          </div>
        </div>
        <div className="fr-timeline-body">
          <div className="fr-track-labels" aria-hidden="true">
            <div className="fr-tl-spacer">
              <div className="fr-tl-mini">Rounds</div>
              <div className="fr-tl-mini">Time</div>
              <div className="fr-tl-mini">Screens</div>
            </div>
            {tracks.map((track) => (
              <div
                key={track.id}
                className={`fr-track-label${track.quiet ? " is-quiet" : ""}`}
                title={track.quiet ? `${track.title} · Not in this run` : track.title}
              >
                <span className="fr-dot" style={{ background: pieceColor(track.piece) }} />
                <span className="fr-track-name">{track.title}</span>
                {track.quiet && <span className="fr-track-quiet">Not in this run</span>}
              </div>
            ))}
          </div>
          <div className="fr-timeline-scroll" ref={scrollRef}>
            <div
              className="fr-timeline-inner"
              style={{ width: `${layout.innerWidth}px` }}
              onPointerDown={startScrub}
            >
              <div className="fr-round-band">
                {layout.bands.map((band) => (
                  <button
                    key={band.round}
                    type="button"
                    className={`fr-round-cell${band.firstIndex === playback.eventIndex ? " selected" : ""}${band.oldPage ? " stale" : ""}${band.compact ? " compact" : ""}`}
                    style={{ left: `${band.left}px`, width: `${band.width}px` }}
                    title={band.oldPage ? `Round ${band.round}: old page read. Jump to this round.` : `Round ${band.round}. Jump to this round.`}
                    aria-label={`Round ${band.round}${band.oldPage ? ", old page read" : ""}. Jump to this round.`}
                    onClick={(event) => {
                      event.stopPropagation();
                      playback.selectEvent(band.firstIndex);
                    }}
                  >
                    <span className="fr-rc-full">{band.fullLabel}</span>
                    <span className="fr-rc-short">{band.shortLabel}</span>
                  </button>
                ))}
              </div>
              <div className="fr-ruler">
                {layout.ticks.map((tick, index) =>
                  tick.major ? (
                    <span key={`t-${index}`}>
                      <span className="fr-tick major" style={{ left: `${tick.left}px` }} />
                      {tick.label !== undefined && (
                        <span
                          className={`fr-tick-label${tick.first ? " first" : ""}${tick.last ? " last" : ""}`}
                          style={{ left: `${tick.left}px` }}
                        >
                          {tick.label}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span key={`m-${index}`} className="fr-tick" style={{ left: `${tick.left}px` }} />
                  ),
                )}
              </div>
              <div className="fr-filmstrip">
                {layout.films.map((film) => (
                  <button
                    key={film.round}
                    type="button"
                    className={`fr-film-btn${film.oldPage ? " stale" : ""}${film.round === selectedRoundNo ? " selected" : ""}`}
                    style={{ left: `${film.left}px` }}
                    title={`Round ${film.round} · ${film.picture}${film.oldPage ? " · old page read" : ""}`}
                    aria-label={`Round ${film.round} picture ${film.picture}${film.oldPage ? ", old page" : ""}. Jump to the read event.`}
                    onClick={(event) => {
                      event.stopPropagation();
                      playback.selectEvent(film.readIndex);
                    }}
                  >
                    <FilmImage picture={film.picture} pictures={pictures} />
                  </button>
                ))}
              </div>
              <div className="fr-tracks">
                {tracks.map((track) => (
                  <div key={track.id} className={`fr-track${track.quiet ? " is-quiet" : ""}`}>
                    {layout.blocks
                      .filter((block) => block.node === track.id)
                      .map((block) => {
                        const event = run.events[block.index];
                        const tip = `${track.title} · round ${block.round} · ${formatDuration(event?.took_ms ?? 0)} at ${formatSeconds(event?.at_ms ?? 0)} · ${
                          event === undefined ? "" : eventStatusWord(event)
                        }${block.stale && event?.piece === "act" ? " · Wasted: chosen on the old page" : ""}`;
                        return (
                          <button
                            key={block.index}
                            type="button"
                            className={`fr-block${block.unsure ? " unsure" : ""}${block.stale ? " stale" : ""}${block.index === playback.eventIndex ? " selected" : ""}`}
                            style={{
                              left: `${block.left}px`,
                              width: `${block.width}px`,
                              background: event === undefined ? undefined : pieceColor(block.piece),
                            }}
                            title={tip}
                            aria-label={tip}
                            onClick={(clickEvent) => {
                              clickEvent.stopPropagation();
                              playback.selectEvent(block.index);
                            }}
                          >
                            {block.label !== undefined && <span className="fr-blk-text">{block.label}</span>}
                          </button>
                        );
                      })}
                  </div>
                ))}
              </div>
              <div className="fr-shade-layer">
                {layout.shades.map((shade, index) => (
                  <div
                    key={index}
                    className={`fr-round-shade${shade.stale ? " stale" : ""}`}
                    style={{ left: `${shade.left}px`, width: `${shade.width}px` }}
                  />
                ))}
              </div>
              <div className="fr-playhead" style={{ left: `${playheadLeft}px` }} aria-hidden="true">
                <div className="fr-playhead-grip" />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function FilmImage({ picture, pictures }: { readonly picture: string; readonly pictures: RunPictures }) {
  const state = pictures.get(picture);
  if (state.kind === "ready" && state.url !== undefined) return <img src={state.url} alt="" draggable={false} />;
  return <span className="fr-film-fallback" aria-hidden="true" />;
}

function StorySectionView({
  section,
  run,
  selectedIndex,
  onHighlightChoice,
}: {
  readonly section: StorySection;
  readonly run: Recording;
  readonly selectedIndex: number;
  readonly onHighlightChoice: (number: number | undefined) => void;
}) {
  const classes = [
    "fr-story-section",
    `fr-story-${section.id}`,
    section.current ? "is-current" : "",
    section.later ? "is-later" : "",
    section.stale ? "is-stale" : "",
  ]
    .filter((value) => value !== "")
    .join(" ");
  return (
    <section className={classes}>
      <h3 className="fr-section-title">
        <span className="fr-sec-num">{SECTION_NUMBERS[section.id]}</span>
        {section.title}
        {section.later && <span className="fr-later-tag">Later in this round</span>}
      </h3>
      <div className="fr-section-body">
        {section.readMeta !== undefined && (
          <p className="fr-meta-line">
            {section.readMeta.includes("Still saw the old page") ? (
              <>
                {section.readMeta.split("Still saw the old page")[0]}
                <strong className="fr-lantern-text">Still saw the old page</strong>
              </>
            ) : (
              section.readMeta
            )}
          </p>
        )}
        {section.lines.map((line, index) => (
          <p key={index}>{line}</p>
        ))}
        {section.goalCheck !== undefined && (
          <div className={`fr-goal-check${section.id === "seen" && run.events[selectedIndex]?.piece === "check_done" ? " is-current" : ""}`}>
            <div className="fr-goal-check-top">
              <span className="fr-goal-check-label">Goal met?</span>
              <span className={`fr-chip ${section.goalCheck.met ? "good" : "warn"}`}>
                {section.goalCheck.met ? "Goal met" : "Goal not met"}
              </span>
              <span className="fr-goal-check-label">code check</span>
            </div>
            <p>
              Code compares the screen with done_when: “<strong>{section.goalCheck.text}</strong>” needs to be{" "}
              {section.goalCheck.checked ? "on" : "off"}. Result: <strong>{section.goalCheck.met ? "yes" : "no"}</strong>.
            </p>
          </div>
        )}
        {section.texts.length > 0 && (
          <div className="fr-seen-texts">
            {section.texts.map((text, index) => (
              <span key={`${index}-${text}`} className="fr-text-chip">
                {text}
              </span>
            ))}
          </div>
        )}
        {section.id === "seen" && section.readMeta !== undefined && section.texts.length === 0 && (
          <p>No text was read on this screen.</p>
        )}
        {section.choices.length > 0 && (
          <ol className="fr-choices">
            {section.choices.map((choice) => (
              <li
                key={choice.number}
                className={`fr-choice${choice.picked || choice.tapped ? " picked" : ""}`}
                title={choice.raw}
                onMouseEnter={() => onHighlightChoice(choice.number)}
                onMouseLeave={() => onHighlightChoice(undefined)}
              >
                <span className="fr-choice-num">{choice.number}</span>
                <span className="fr-choice-text">{choice.text}</span>
                {(choice.picked || choice.tapped) && (
                  <span className="fr-choice-tag">{choice.picked ? "chosen" : "tapped"}</span>
                )}
              </li>
            ))}
          </ol>
        )}
        {section.leftOut.length > 0 && (
          <div className="fr-left-out">
            <div className="fr-left-out-title">Left out</div>
            <ul className="fr-left-out-list">
              {section.leftOut.map((item, index) => (
                <li key={`${index}-${item.raw}`} className="fr-left-out-item" title={item.raw}>
                  <span className="fr-reason-chip">{item.reason}</span>
                  <span className="fr-lo-text">{item.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {section.models.map((model) => (
          <div key={model.id} className={`fr-pick-block${model.active ? " is-current" : ""}${model.later ? " is-later" : ""}`}>
            <div className="fr-pick-head">
              <span className="fr-model-name">{model.model}</span>
              <span className={`fr-chip ${model.piece === "decision_model" ? "warn" : "good"}`}>{model.statusText}</span>
              {model.needsPercent !== undefined && (
                <span className="fr-pick-needs">Must be {model.needsPercent} sure to pick alone</span>
              )}
              {model.later && <span className="fr-later-tag">Later in this round</span>}
            </div>
            {model.piece === "decision_model" && model.needs !== undefined && model.needsPercent !== undefined && (
              <>
                <div className="fr-bar-scale">
                  <span className="fr-scale-end zero">0%</span>
                  <span className="fr-scale-need" style={{ left: `${Math.max(0, Math.min(100, model.needs * 100))}%` }}>
                    {model.needsPercent} line
                  </span>
                  <span className="fr-scale-end hundred">100%</span>
                </div>
                {model.top.map((entry) => (
                  <div
                    key={entry.number}
                    className={`fr-pick-row${entry.chosen ? " chosen" : ""}`}
                    title={`${entry.number}: ${entry.raw} · ${entry.percent}`}
                    onMouseEnter={() => onHighlightChoice(entry.number)}
                    onMouseLeave={() => onHighlightChoice(undefined)}
                  >
                    <div className="fr-pick-row-top">
                      <span className="fr-choice-num">{entry.number}</span>
                      <span className="fr-pick-text">{entry.text}</span>
                      {entry.chosen && <span className="fr-pick-chosen-tag">chosen</span>}
                      <span className="fr-pick-pct">{entry.percent}</span>
                    </div>
                    <div className="fr-bar-track">
                      <div className="fr-bar-fill" style={{ width: `${Math.max(0, Math.min(100, entry.probability * 100))}%` }} />
                      <div className="fr-bar-need-line" style={{ left: `${Math.max(0, Math.min(100, (model.needs ?? 0) * 100))}%` }} />
                    </div>
                  </div>
                ))}
              </>
            )}
            <p className="fr-pick-summary">{model.summary}</p>
            {model.note !== undefined && <p className="fr-model-note">{model.note}</p>}
          </div>
        ))}
        {section.id === "done" && section.action !== undefined && (
          <>
            <p title={section.action.raw}>
              <span className="fr-act-kind">{section.action.kind}</span>
              {section.action.text}
            </p>
            {section.action.point !== undefined ? (
              <p className="fr-tap-line">
                Tap point: {section.action.point.x}, {section.action.point.y} on the {run.device.width} × {run.device.height} screen.
              </p>
            ) : (
              <p className="fr-tap-line">No tap point. This {section.action.kind} is not a tap.</p>
            )}
            {section.action.wasted && <p className="fr-stale-inline-block">Wasted: chosen on the old page.</p>}
          </>
        )}
      </div>
    </section>
  );
}

