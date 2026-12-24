import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AudioSetupPlan, PhoneAudioRoute } from "../../../shared/audio.js";
import { isReady, type Device } from "../../../shared/devices.js";
import type { DeviceLook } from "../../../shared/looks.js";
import { Icon } from "../Icons";
import { onePerPhone } from "../lookUtils";
import { useCamera } from "../useCamera";
import { useDevices } from "../useDevices";
import { AudioIcon } from "./icons";
import { LevelMeter } from "./LevelMeter";
import {
  addStandaloneVirtualTarget,
  addVirtualTargetAndLink,
  androidDeviceKey,
  buildDeviceGroups,
  filterDeviceGroups,
  groupMatchesKey,
  linkForPort,
  linkForTarget,
  mergeTargets,
  portDirectionLabel,
  removePortLink,
  setPortLink,
  targetKindLabel,
  toggleTargetMute,
  validTargetsForPort,
  type AudioDeviceGroup,
  type DeviceAudioPort,
  type DeviceTone,
  type PcTarget,
  type RoutingState,
  type SwitchAudioDevice,
} from "./routing.js";
import { getRoutingState, updateRoutingState, useRoutingState } from "./store";
import { syncAudioHelpers } from "./sync";
import { usePhoneAudioState } from "./useAudioState";
import "./audio.css";

const NO_SWITCHES: readonly SwitchAudioDevice[] = [];
const NO_ROUTES: Readonly<Record<string, PhoneAudioRoute>> = {};

interface LinkLine {
  readonly id: string;
  readonly path: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly tone: DeviceTone;
  readonly muted: boolean;
}

export interface AudioRoutingViewProps {
  readonly filterDeviceKey?: string | undefined;
  readonly looks: Readonly<Record<string, DeviceLook>>;
  readonly onBack: () => void;
  /** Connected Switches, when the shell knows their addresses. */
  readonly switches?: readonly SwitchAudioDevice[] | undefined;
  /** A local stream URL for OBS, when the shell has one. The card is hidden otherwise. */
  readonly streamUrl?: string | undefined;
}

/** Audio routing page: device ports on the left, PC targets on the right, links drawn as arrows. */
export function AudioRoutingView({
  filterDeviceKey,
  looks,
  onBack,
  switches,
  streamUrl,
}: AudioRoutingViewProps) {
  const result = useDevices();
  const camera = useCamera();
  const audioRuntime = usePhoneAudioState();
  const routingState = useRoutingState();
  const [plan, setPlan] = useState<AudioSetupPlan>();
  const [routes, setRoutes] = useState<Readonly<Record<string, PhoneAudioRoute>>>();
  const [syncError, setSyncError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [filterOverride, setFilterOverride] = useState<{
    readonly from: string | undefined;
    readonly value: string | undefined;
  }>();
  const filterKey =
    filterOverride !== undefined && filterOverride.from === filterDeviceKey
      ? filterOverride.value
      : filterDeviceKey;
  const [openPortId, setOpenPortId] = useState<string>();
  const [popoverPosition, setPopoverPosition] = useState<{ readonly left: number; readonly top: number }>();
  const [lines, setLines] = useState<readonly LinkLine[]>([]);

  const boardRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const portJackRefs = useRef(new Map<string, HTMLSpanElement>());
  const targetJackRefs = useRef(new Map<string, HTMLSpanElement>());
  const runtimeRef = useRef(audioRuntime.state);
  const groupsRef = useRef<readonly AudioDeviceGroup[]>([]);
  const syncQueue = useRef<Promise<void>>(Promise.resolve());
  const didInitialSync = useRef(false);

  // A phone with two connections shows once, as the connection that already has links.
  const linkedDeviceKeys = useMemo(
    () => new Set(routingState.links.map((link) => link.portId.slice(0, link.portId.lastIndexOf(":")))),
    [routingState.links],
  );
  const readyDevices = useMemo<readonly Device[]>(
    () =>
      result?.ok === true
        ? onePerPhone(result.devices.filter(isReady), looks, (serial) => linkedDeviceKeys.has(androidDeviceKey(serial)))
        : [],
    [result, looks, linkedDeviceKeys],
  );
  const serialKey = readyDevices.map((device) => device.serial).join("|");
  const serials = useMemo(() => (serialKey === "" ? [] : serialKey.split("|")), [serialKey]);

  const routesLoaded = routes !== undefined;
  const groups = useMemo(
    () => buildDeviceGroups({ devices: readyDevices, routes: routes ?? NO_ROUTES, switches: switches ?? NO_SWITCHES }),
    [readyDevices, routes, switches],
  );
  const targets = useMemo(() => mergeTargets(routingState.targets, plan), [routingState.targets, plan]);
  const portMap = useMemo(() => {
    const map = new Map<string, DeviceAudioPort>();
    for (const group of groups) {
      for (const port of group.ports) map.set(port.id, port);
    }
    return map;
  }, [groups]);
  const targetMap = useMemo(() => new Map(targets.map((target) => [target.id, target])), [targets]);
  const portTone = useMemo(() => {
    const map = new Map<string, DeviceTone>();
    for (const group of groups) {
      for (const port of group.ports) map.set(port.id, group.tone);
    }
    return map;
  }, [groups]);

  const selectedFilterKey =
    filterKey !== undefined && groups.some((group) => groupMatchesKey(group, filterKey)) ? filterKey : undefined;
  const visibleGroups = useMemo(
    () => filterDeviceGroups(groups, selectedFilterKey),
    [groups, selectedFilterKey],
  );
  const visibleLinks = useMemo(() => {
    const visiblePortIds = new Set(visibleGroups.flatMap((group) => group.ports.map((port) => port.id)));
    const targetIds = new Set(targets.map((target) => target.id));
    return routingState.links.filter((link) => visiblePortIds.has(link.portId) && targetIds.has(link.targetId));
  }, [visibleGroups, targets, routingState.links]);
  const activeOpenPortId = openPortId !== undefined && portMap.has(openPortId) ? openPortId : undefined;

  useEffect(() => {
    runtimeRef.current = audioRuntime.state;
  }, [audioRuntime.state]);

  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.audioSetupPlan().then(
      (next) => {
        if (!cancelled) setPlan(next);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadRoutes = (): void => {
      void Promise.all(
        serials.map(async (serial) => {
          try {
            const route = await window.ghosthands.audioRoute(serial);
            return [serial, route] as const;
          } catch {
            return undefined;
          }
        }),
      ).then((entries) => {
        if (cancelled) return;
        const next: Record<string, PhoneAudioRoute> = {};
        for (const entry of entries) {
          if (entry !== undefined) next[entry[0]] = entry[1];
        }
        setRoutes(next);
      });
    };
    loadRoutes();
    const timer = setInterval(loadRoutes, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [serials]);

  const enqueueSync = useCallback((nextState: RoutingState) => {
    const runtime = runtimeRef.current;
    if (runtime === undefined) return;
    syncQueue.current = syncQueue.current
      .then(async () => {
        const latestRuntime = runtimeRef.current;
        if (latestRuntime === undefined) return;
        const outcome = await syncAudioHelpers(groupsRef.current, nextState, latestRuntime);
        runtimeRef.current = outcome.runtime;
        setSyncError(outcome.error);
      })
      .catch((cause: unknown) => {
        setSyncError(cause instanceof Error ? cause.message : String(cause));
      });
  }, []);

  useEffect(() => {
    if (didInitialSync.current) return;
    if (result === undefined || !audioRuntime.loaded || !routesLoaded) return;
    const runtime = audioRuntime.state;
    if (runtime === undefined) return;
    didInitialSync.current = true;
    runtimeRef.current = runtime;
    groupsRef.current = groups;
    const saved = getRoutingState();
    if (saved.links.length > 0) enqueueSync(saved);
  }, [result, audioRuntime.loaded, audioRuntime.state, routesLoaded, groups, enqueueSync]);

  const applyState = useCallback(
    (updater: (state: RoutingState) => RoutingState) => {
      const next = updateRoutingState(updater);
      enqueueSync(next);
      return next;
    },
    [enqueueSync],
  );

  useEffect(() => {
    if (activeOpenPortId === undefined) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popoverRef.current?.contains(target) === true) return;
      setOpenPortId(undefined);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpenPortId(undefined);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeOpenPortId]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (board === null) {
      setLines([]);
      return;
    }
    const measure = (): void => {
      const boardRect = board.getBoundingClientRect();
      const next: LinkLine[] = [];
      for (const link of visibleLinks) {
        const portElement = portJackRefs.current.get(link.portId);
        const targetElement = targetJackRefs.current.get(link.targetId);
        const port = portMap.get(link.portId);
        if (portElement === undefined || targetElement === undefined || port === undefined) continue;
        const portRect = portElement.getBoundingClientRect();
        const targetRect = targetElement.getBoundingClientRect();
        const x1 = portRect.left + portRect.width / 2 - boardRect.left;
        const y1 = portRect.top + portRect.height / 2 - boardRect.top;
        const x2 = targetRect.left + targetRect.width / 2 - boardRect.left;
        const y2 = targetRect.top + targetRect.height / 2 - boardRect.top;
        const bend = Math.max(48, Math.abs(x2 - x1) * 0.42);
        const muted =
          routingState.mutedTargetIds.includes(link.targetId) ||
          routingState.mutedDeviceKeys.includes(port.deviceKey);
        next.push({
          id: link.id,
          path: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`,
          x: (x1 + x2) / 2,
          y: (y1 + y2) / 2,
          angle: port.direction === "input" ? 0 : 180,
          tone: portTone.get(port.id) ?? "ecto",
          muted,
        });
      }
      setLines(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [
    visibleLinks,
    portMap,
    portTone,
    routingState.mutedTargetIds,
    routingState.mutedDeviceKeys,
  ]);

  const openPopover = (port: DeviceAudioPort, element: HTMLElement): void => {
    if (activeOpenPortId === port.id) {
      setOpenPortId(undefined);
      return;
    }
    const board = boardRef.current;
    if (board === null) return;
    const boardRect = board.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.right - boardRect.left + 18), Math.max(8, boardRect.width - 292));
    const top = Math.min(Math.max(8, rect.top - boardRect.top - 28), Math.max(8, boardRect.height - 300));
    setPopoverPosition({ left, top });
    setOpenPortId(port.id);
  };

  const chooseTarget = (port: DeviceAudioPort, target: PcTarget): void => {
    applyState((state) => {
      const current = linkForPort(state.links, port.id);
      if (current !== undefined && current.targetId === target.id) return removePortLink(state, port.id);
      return setPortLink(state, port, target);
    });
    setOpenPortId(undefined);
  };

  const createAndLink = (port: DeviceAudioPort): void => {
    applyState((state) => addVirtualTargetAndLink(state, port).state);
    setOpenPortId(undefined);
  };

  const unlink = (portId: string): void => {
    applyState((state) => removePortLink(state, portId));
    setOpenPortId(undefined);
  };

  const createVirtual = (kind: "virtual-mic" | "virtual-speaker"): void => {
    applyState((state) => addStandaloneVirtualTarget(state, kind).state);
  };

  const muteTarget = (targetId: string): void => {
    applyState((state) => toggleTargetMute(state, targetId));
  };

  const obsUrl = streamUrl !== undefined && streamUrl.trim() !== "" ? streamUrl.trim() : undefined;

  const copyStream = (): void => {
    if (obsUrl === undefined) return;
    void window.ghosthands
      .copyText(obsUrl)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };

  const openPort = activeOpenPortId === undefined ? undefined : portMap.get(activeOpenPortId);
  const openPortLink = openPort === undefined ? undefined : linkForPort(routingState.links, openPort.id);
  const validTargets = openPort === undefined ? [] : validTargetsForPort(openPort, targets, routingState.links);

  const cameraInfo = camera.info;
  const onWindows = cameraInfo?.platform === "win32" && cameraInfo.virtualCamera.backend === "directshow";
  let windowsCard: ReactNode;
  if (onWindows) {
    const state = camera.state;
    let owner = "none is using it right now.";
    if (state?.running === true) {
      if (state.audioOnly === true) owner = "Audio-only mode is using it.";
      else if (state.cameraFacing === "front") owner = "Front camera is using it.";
      else if (state.cameraFacing === "back") owner = "Back camera is using it.";
      else owner = "A camera is using it.";
    }
    windowsCard = (
      <section className="audio-info-card" aria-label="Windows virtual camera">
        <h2 className="label audio-info-title">
          <AudioIcon name="warning" size="sm" /> Windows
        </h2>
        <p className="small audio-card-strong">Windows has one virtual camera; {owner}</p>
      </section>
    );
  }

  return (
    <section className="audio-routing" aria-labelledby="audio-routing-title">
      <header className="audio-head">
        <div className="audio-head-copy">
          <button type="button" className="btn sm ghost audio-back" onClick={onBack}>
            <Icon name="back" size="sm" /> Back to canvas
          </button>
          <h1 id="audio-routing-title" className="title">
            Audio routing
          </h1>
          <p className="small muted">One patch panel for all connected devices. Links stay on this PC.</p>
        </div>
        <label className="audio-filter">
          <span className="small muted">Showing:</span>
          <select
            className="audio-filter-select"
            aria-label="Filter devices"
            value={selectedFilterKey ?? ""}
            onChange={(event) =>
              setFilterOverride({
                from: filterDeviceKey,
                value: event.target.value === "" ? undefined : event.target.value,
              })
            }
          >
            <option value="">All devices</option>
            {groups.map((group) => (
              <option key={group.key} value={group.key}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
      </header>

      {result?.ok === false && (
        <p className="notice small audio-notice">
          <strong>adb is not ready.</strong> {result.error}
        </p>
      )}
      {syncError !== undefined && (
        <p className="error-text small audio-notice" role="alert">
          {syncError}
        </p>
      )}

      <div ref={boardRef} className="audio-board">
        <svg className="audio-lines" aria-hidden="true">
          {lines.map((line) => (
            <g key={line.id} className={`audio-line tone-${line.tone}${line.muted ? " muted" : ""}`}>
              <path d={line.path} />
              <polygon
                points="6,0 -4,-5 -4,5"
                transform={`translate(${line.x} ${line.y}) rotate(${line.angle})`}
              />
            </g>
          ))}
        </svg>

        <div className="audio-devices" aria-label="Devices">
          <h2 className="label audio-col-title">Devices</h2>
          {visibleGroups.length === 0 ? (
            <p className="small muted audio-empty">
              No devices connected. Connect a phone or Switch to route its audio.
            </p>
          ) : (
            visibleGroups.map((group) => (
              <section key={group.key} className="audio-device-card" aria-label={group.name}>
                <header className="audio-device-head">
                  <span className={`audio-device-icon tone-${group.tone}`}>
                    <Icon name={group.icon} size="sm" />
                  </span>
                  <h3 className="audio-device-name">{group.name}</h3>
                  <span className="small muted audio-port-count">
                    {group.ports.length} audio {group.ports.length === 1 ? "port" : "ports"}
                  </span>
                </header>
                <ul className="audio-port-list">
                  {group.ports.map((port) => {
                    const link = linkForPort(routingState.links, port.id);
                    const linkedTarget = link === undefined ? undefined : targetMap.get(link.targetId);
                    const linked = link !== undefined;
                    return (
                      <li key={port.id}>
                        <button
                          type="button"
                          className={`audio-port-row${activeOpenPortId === port.id ? " open" : ""}`}
                          aria-haspopup="dialog"
                          aria-expanded={activeOpenPortId === port.id}
                          aria-label={`${linked ? `Change link for ${port.label}` : `Link ${port.label}`}${
                            linkedTarget === undefined ? "" : `, linked to ${linkedTarget.name}`
                          }`}
                          onClick={(event) => openPopover(port, event.currentTarget)}
                        >
                          <span className={`audio-port-icon tone-${group.tone}`}>
                            <AudioIcon name={port.direction === "input" ? "mic" : "speaker"} size="sm" />
                          </span>
                          <span className="audio-port-label">{port.label}</span>
                          <span className="audio-port-dir label">{portDirectionLabel(port.direction)}</span>
                          <span
                            ref={(element) => {
                              if (element !== null) portJackRefs.current.set(port.id, element);
                              else portJackRefs.current.delete(port.id);
                            }}
                            className={`audio-jack tone-${group.tone}${linked ? " linked" : ""}`}
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
          <p className="audio-never-change small">
            <Icon name="check" size="sm" /> PC default devices are never changed.
          </p>
          {plan !== undefined && plan.notes.length > 0 && (
            <ul className="audio-plan-notes small muted">
              {plan.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="audio-pc-devices" aria-label="PC devices">
          <h2 className="label audio-col-title">PC devices</h2>
          <ul className="audio-target-list">
            {targets.map((target) => {
              const link = linkForTarget(routingState.links, target.id);
              const port = link === undefined ? undefined : portMap.get(link.portId);
              const muted = routingState.mutedTargetIds.includes(target.id);
              const active =
                link !== undefined &&
                !muted &&
                (port === undefined || !routingState.mutedDeviceKeys.includes(port.deviceKey));
              const tone: DeviceTone = port === undefined ? "ecto" : (portTone.get(port.id) ?? "ecto");
              return (
                <li
                  key={target.id}
                  className={`audio-target-row tone-${tone}${link !== undefined ? " linked" : ""}${muted ? " muted" : ""}`}
                  title={port === undefined ? undefined : `Linked to ${port.deviceName} ${port.label}`}
                >
                  <span
                    ref={(element) => {
                      if (element !== null) targetJackRefs.current.set(target.id, element);
                      else targetJackRefs.current.delete(target.id);
                    }}
                    className={`audio-jack tone-${tone}${link !== undefined ? " linked" : ""}${muted ? " muted" : ""}`}
                    aria-hidden="true"
                  />
                  <span className="audio-target-name" title={target.name}>{target.name}</span>
                  <span className="audio-chip label">{targetKindLabel(target.kind)}</span>
                  <LevelMeter active={active} muted={muted} label={target.name} />
                  <button
                    type="button"
                    className="icon-btn sm audio-mute-btn"
                    aria-pressed={muted}
                    aria-label={muted ? `Unmute ${target.name}` : `Mute ${target.name}`}
                    title={muted ? "Unmute" : "Mute"}
                    onClick={() => muteTarget(target.id)}
                  >
                    <AudioIcon name={muted ? "speaker-muted" : "speaker"} size="sm" />
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="audio-new-target" onClick={() => createVirtual("virtual-mic")}>
            <AudioIcon name="plus" size="sm" /> New virtual mic
          </button>
          <button type="button" className="audio-new-target" onClick={() => createVirtual("virtual-speaker")}>
            <AudioIcon name="plus" size="sm" /> New virtual speaker
          </button>
        </div>

        {openPort !== undefined && popoverPosition !== undefined && (
          <div
            ref={popoverRef}
            className="audio-link-popover"
            role="dialog"
            aria-label={`Link ${openPort.label} to`}
            style={{ left: `${popoverPosition.left}px`, top: `${popoverPosition.top}px` }}
          >
            <h3 className="label audio-pop-title">Link {openPort.label} to</h3>
            <div className="audio-pop-list" role="group" aria-label="Valid targets">
              {validTargets.map((target) => {
                const selected = openPortLink?.targetId === target.id;
                return (
                  <button
                    key={target.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`audio-pop-option${selected ? " selected" : ""}`}
                    onClick={() => chooseTarget(openPort, target)}
                  >
                    <span className="audio-pop-icon">
                      <AudioIcon name={target.direction === "mic" ? "mic" : "speaker"} size="sm" />
                    </span>
                    <span className="audio-pop-name">{target.name}</span>
                    <span className="audio-chip label">{targetKindLabel(target.kind)}</span>
                    {selected && <Icon name="check" size="sm" />}
                  </button>
                );
              })}
            </div>
            <button type="button" className="audio-pop-option audio-pop-new" onClick={() => createAndLink(openPort)}>
              <span className="audio-pop-icon">
                <AudioIcon name="plus" size="sm" />
              </span>
              <span className="audio-pop-name">
                {openPort.direction === "input" ? "New virtual mic" : "New virtual speaker"}
              </span>
            </button>
            {openPortLink !== undefined && (
              <button
                type="button"
                className="audio-pop-option audio-pop-remove"
                onClick={() => unlink(openPort.id)}
              >
                <span className="audio-pop-icon">
                  <Icon name="x" size="sm" />
                </span>
                <span className="audio-pop-name">Remove link</span>
              </button>
            )}
          </div>
        )}
      </div>

      {(windowsCard !== undefined || obsUrl !== undefined) && (
        <div className="audio-bottom-cards">
          {windowsCard}
          {obsUrl !== undefined && (
            <section className="audio-info-card" aria-label="Stream to OBS">
              <h2 className="label audio-info-title">Stream to OBS</h2>
              <div className="audio-stream-row">
                <code className="code audio-stream-url">{obsUrl}</code>
                <button type="button" className="btn sm" onClick={copyStream}>
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="small muted">
                This PC only. Add it in OBS as a Media Source. Full quality, no driver needed.
              </p>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
