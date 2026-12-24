import { useCallback, useEffect, useState } from "react";
import "./workspace.css";
import { displayName, type Device } from "../../../shared/devices.js";import type { SwitchCapabilities } from "../../../shared/switch.js";
import { BackupsSection } from "./BackupsSection";
import { DoctorSection } from "./DoctorSection";
import { FilesSection } from "./FilesSection";
import { Icon, type IconName } from "../Icons";
import { ModsSection } from "./ModsSection";
import {
  WORKSPACE_SECTION_LABELS,
  WORKSPACE_SECTIONS,
  androidReachable,
  androidScreenAvailable,
  chooseInitialSection,
  deviceStatusLabel,
  doctorCounts,
  isSwitchDeviceKey,
  switchHasScreen,
  switchReachable,
  type WorkspaceSection,
} from "./model";
import { OverviewSection } from "./OverviewSection";
import { RescueSection } from "./RescueSection";
import { useDevicePins } from "./useDevicePins";
import { useDevices } from "../useDevices";
import { useDoctor } from "./useDoctor";
import { useHealth } from "../useHealth";

const SECTION_ICONS: Readonly<Record<WorkspaceSection, IconName>> = {
  overview: "phone",
  doctor: "shield",
  files: "layers",
  mods: "sliders",
  backups: "copy",
  rescue: "wake",
};

export type { WorkspaceSection } from "./model";

export function DeviceWorkspace({
  deviceKey,
  givenName,
  section,
  onSection,
  onBack,
  onOpenRescue,
}: {
  readonly deviceKey: string;
  /** The name the user gave this device, if any. */
  readonly givenName?: string | undefined;
  readonly section?: WorkspaceSection | undefined;
  readonly onSection?: ((section: WorkspaceSection) => void) | undefined;
  readonly onBack: () => void;
  readonly onOpenRescue: () => void;
}) {
  const key = deviceKey.trim();
  const isSwitch = isSwitchDeviceKey(key);
  const result = useDevices();
  const { health, refresh: refreshHealth } = useHealth();
  const { serials: savedPins, refresh: refreshPins } = useDevicePins();
  const doctor = useDoctor(isSwitch ? "switch" : "android", key);

  const [probeState, setProbeState] = useState<{
    readonly key: string;
    readonly requestKey: string;
    readonly done: boolean;
    readonly capabilities?: SwitchCapabilities;
    readonly error?: string;
  }>();
  const [refreshTick, setRefreshTick] = useState(0);
  const [pickedSection, setPickedSection] = useState<WorkspaceSection>();
  const [androidDestination, setAndroidDestination] = useState<string>();
  const [androidDestinationError, setAndroidDestinationError] = useState<string>();
  const [switchFolder, setSwitchFolder] = useState<string>();
  const requestKey = `${key}:${refreshTick}`;

  useEffect(() => {
    if (!isSwitch) return;
    let cancelled = false;
    window.ghosthands.switchProbe(key).then(
      (next) => {
        if (cancelled) return;
        setProbeState({ key, requestKey, done: true, capabilities: next });
      },
      (cause: unknown) => {
        if (cancelled) return;
        setProbeState({
          key,
          requestKey,
          done: true,
          error: cause instanceof Error ? cause.message : String(cause),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isSwitch, key, requestKey]);

  const probe = probeState?.key === key ? probeState : undefined;
  const capabilities = probe?.capabilities;
  const probeDone = probe?.done === true;
  const probeError = probe?.error;

  const device: Device | undefined =
    result?.ok === true ? result.devices.find((item) => item.serial === key) : undefined;
  const deviceHealth = health.find((item) => item.serial === key);
  const dataLoaded = isSwitch ? probeDone : result !== undefined;
  const reachable = isSwitch ? switchReachable(capabilities) : androidReachable(device);
  const hasScreen = isSwitch ? switchHasScreen(capabilities) : androidScreenAvailable(device);

  const initialSection = chooseInitialSection({
    reachable,
    hasScreen,
    ...(section === undefined ? {} : { requested: section }),
  });
  const activeSection = pickedSection ?? (dataLoaded ? initialSection : undefined);
  const doctorCountsValue = doctorCounts(doctor.checks);
  const refreshDoctor = doctor.reload;

  const refreshDevice = useCallback(() => {
    if (isSwitch) setRefreshTick((value) => value + 1);
    else refreshHealth();
    refreshDoctor();
  }, [isSwitch, refreshDoctor, refreshHealth]);

  useEffect(() => {
    if (activeSection === "rescue") refreshPins();
  }, [activeSection, refreshPins]);

  const selectSection = (next: WorkspaceSection): void => {
    setPickedSection(next);
    onSection?.(next);
  };

  const chooseAndroidDestination = useCallback(async (): Promise<void> => {
    setAndroidDestinationError(undefined);
    try {
      const outcome = await window.ghosthands.rescueChooseFolder();
      if (outcome.ok) setAndroidDestination(outcome.path);
      else if (outcome.cancelled !== true) setAndroidDestinationError(outcome.error);
    } catch (error) {
      setAndroidDestinationError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  const onSwitchFolderChosen = useCallback((path: string) => {
    setSwitchFolder(path);
  }, []);

  const name = isSwitch
    ? "Nintendo Switch"
    : device === undefined
      ? key === ""
        ? "Device"
        : key
      : givenName === undefined || givenName === ""
        ? displayName(device)
        : givenName;
  const statusText = isSwitch
    ? !reachable
      ? "Not reachable"
      : hasScreen
        ? `Connected at ${key}`
        : `Screen unavailable at ${key}`
    : device === undefined
      ? result?.ok === false
        ? "adb unavailable"
        : "Not connected"
      : deviceStatusLabel(device);

  return (
    <section className="dw-root" aria-label={`${name} workspace`}>
      <nav className="dw-side" aria-label={`${name} sections`}>
        <button type="button" className="btn sm ghost dw-back" onClick={onBack}>
          <Icon name="back" size="sm" />
          Back to canvas
        </button>
        <div className="dw-device-head">
          <span className="dw-device-icon" aria-hidden="true">
            <Icon name={isSwitch ? "gamepad" : "phone"} />
          </span>
          <div className="dw-device-copy">
            <span className="dw-device-name">{name}</span>
            <span className="dw-device-status">{statusText}</span>
          </div>
        </div>
        <div className="dw-nav" role="group" aria-label="Workspace sections">
          {WORKSPACE_SECTIONS.map((entry) => {
            const active = entry === activeSection;
            return (
              <button
                key={entry}
                type="button"
                className="dw-nav-btn"
                aria-current={active ? "page" : undefined}
                onClick={() => selectSection(entry)}
              >
                <Icon name={SECTION_ICONS[entry]} size="sm" />
                <span className="dw-nav-label">{WORKSPACE_SECTION_LABELS[entry]}</span>
                {entry === "doctor" && doctorCountsValue.flagged > 0 && (
                  <span
                    className="dw-nav-count"
                    aria-label={`${doctorCountsValue.flagged} check${doctorCountsValue.flagged === 1 ? "" : "s"} need attention`}
                  >
                    {doctorCountsValue.flagged}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="dw-side-note">One device at a time. Changes stay on this device.</p>
      </nav>

      <div className={activeSection === "files" && !isSwitch ? "dw-main dw-main-fill" : "dw-main"}>
        {probeError !== undefined && activeSection !== undefined && (
          <p className="dw-error dw-main-error" role="alert">
            {probeError}
          </p>
        )}
        {activeSection === undefined ? (
          <div className="dw-page">
            <div className="dw-empty">
              <strong>Checking {name}</strong>
              <span>Reading the device state. This takes a moment.</span>
            </div>
          </div>
        ) : activeSection === "overview" ? (
          <OverviewSection
            name={name}
            isSwitch={isSwitch}
            device={device}
            health={deviceHealth}
            capabilities={capabilities}
            checks={doctor.checks}
            doctorLoading={doctor.loading}
            doctorError={doctor.error}
            onOpenDoctor={() => selectSection("doctor")}
            onCheckAgain={refreshDoctor}
          />
        ) : activeSection === "doctor" ? (
          <DoctorSection name={name} doctor={doctor} />
        ) : activeSection === "files" ? (
          <FilesSection
            serial={key}
            name={name}
            isSwitch={isSwitch}
            reachable={reachable}
            capabilities={capabilities}
            switchFolder={switchFolder}
            onSwitchFolderChosen={onSwitchFolderChosen}
          />
        ) : activeSection === "mods" ? (
          <ModsSection
            serial={key}
            name={name}
            isSwitch={isSwitch}
            reachable={reachable}
            capabilities={capabilities}
            checks={doctor.checks}
            switchFolder={switchFolder}
            onSwitchFolderChosen={onSwitchFolderChosen}
            onDeviceRefresh={refreshDevice}
          />
        ) : activeSection === "backups" ? (
          <BackupsSection
            serial={key}
            name={name}
            isSwitch={isSwitch}
            reachable={reachable}
            androidDestination={androidDestination}
            androidDestinationError={androidDestinationError}
            onChooseAndroidDestination={chooseAndroidDestination}
            switchFolder={switchFolder}
            onSwitchFolderChosen={onSwitchFolderChosen}
          />
        ) : (
          <RescueSection
            serial={key}
            name={name}
            isSwitch={isSwitch}
            reachable={reachable}
            hasScreen={hasScreen}
            device={device}
            capabilities={capabilities}
            savedPins={savedPins}
            androidDestination={androidDestination}
            androidDestinationError={androidDestinationError}
            onChooseAndroidDestination={chooseAndroidDestination}
            switchFolder={switchFolder}
            onSwitchFolderChosen={onSwitchFolderChosen}
            onDeviceRefresh={refreshDevice}
            onOpenRescue={onOpenRescue}
          />
        )}
      </div>
    </section>
  );
}
