import type { Device, DoctorCheck } from "../../../shared/devices.js";
import type { DeviceHealth } from "../../../shared/health.js";
import { SWITCH_ONLINE_BAN_WARNING, type SwitchCapabilities } from "../../../shared/switch.js";
import { androidFacts, doctorCounts, switchFacts } from "./model";

export function OverviewSection({
  name,
  isSwitch,
  device,
  health,
  capabilities,
  checks,
  doctorLoading,
  doctorError,
  onOpenDoctor,
  onCheckAgain,
}: {
  readonly name: string;
  readonly isSwitch: boolean;
  readonly device: Device | undefined;
  readonly health: DeviceHealth | undefined;
  readonly capabilities: SwitchCapabilities | undefined;
  readonly checks: readonly DoctorCheck[];
  readonly doctorLoading: boolean;
  readonly doctorError: string | undefined;
  readonly onOpenDoctor: () => void;
  readonly onCheckAgain: () => void;
}) {
  const facts = isSwitch
    ? switchFacts(capabilities?.ip ?? name, capabilities)
    : device === undefined
      ? []
      : androidFacts(device, health);
  const counts = doctorCounts(checks);

  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Overview</h1>
          <p className="dw-page-sub">
            {isSwitch
              ? `Connection and module status for ${name}. Changes stay on this Switch.`
              : `Connection, battery and check status for ${name}. Changes stay on this device.`}
          </p>
        </div>
        <div className="dw-actions">
          <button type="button" className="btn sm" disabled={doctorLoading} onClick={onCheckAgain}>
            {doctorLoading ? "Checking" : "Check again"}
          </button>
          <button type="button" className="btn sm primary" onClick={onOpenDoctor}>
            Open doctor
          </button>
        </div>
      </header>

      <div className="dw-overview-cards">
        <section className="dw-card" aria-labelledby="dw-overview-facts">
          <div className="dw-card-head">
            <h2 id="dw-overview-facts" className="dw-card-title">
              Device facts
            </h2>
            <span className="dw-chip">{isSwitch ? "Switch" : "Android"}</span>
          </div>
          {facts.length === 0 ? (
            <div className="dw-empty">
              <strong>Not connected</strong>
              <span>Connect the device and allow debugging to see its facts.</span>
            </div>
          ) : (
            <dl className="dw-facts">
              {facts.map((fact) => (
                <div key={fact.label} className="dw-fact-pair">
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {!isSwitch && health?.lastError !== undefined && (
            <p className="dw-error" role="status">
              Last error: {health.lastError}
            </p>
          )}
          {isSwitch && (
            <div className="dw-warning" role="note">
              <span className="dw-dot warn" aria-hidden="true" />
              <span>{SWITCH_ONLINE_BAN_WARNING}</span>
            </div>
          )}
        </section>

        <aside className="dw-side-card" aria-labelledby="dw-overview-status">
          <div className="dw-card-head">
            <h2 id="dw-overview-status" className="dw-label">
              Status
            </h2>
          </div>
          {doctorError !== undefined && (
            <p className="dw-error" role="alert">
              {doctorError}
            </p>
          )}
          <ul className="dw-status-list">
            <li className="dw-status-row">
              <span className="dw-status-name">
                <span className="dw-dot ok" aria-hidden="true" />
                OK
              </span>
              <span className="dw-status-value ok">{counts.ok}</span>
            </li>
            <li className="dw-status-row">
              <span className="dw-status-name">
                <span className="dw-dot warn" aria-hidden="true" />
                Warnings
              </span>
              <span className="dw-status-value warn">{counts.warn}</span>
            </li>
            <li className="dw-status-row">
              <span className="dw-status-name">
                <span className="dw-dot fail" aria-hidden="true" />
                Failed
              </span>
              <span className="dw-status-value fail">{counts.fail}</span>
            </li>
          </ul>
          {doctorLoading && <p className="dw-note">Running checks for {name}.</p>}
          {!doctorLoading && counts.flagged > 0 && (
            <p className="dw-note">
              {counts.flagged} check{counts.flagged === 1 ? "" : "s"} need attention. Open the doctor for details
              {counts.fixable > 0 ? ` and ${counts.fixable} fix${counts.fixable === 1 ? "" : "es"}` : ""}.
            </p>
          )}
          {!doctorLoading && counts.flagged === 0 && checks.length > 0 && (
            <p className="dw-note">All checks passed. Run a check again after changing settings.</p>
          )}
          <p className="dw-note">Checks and fixes apply to {name} only.</p>
        </aside>
      </div>
    </div>
  );
}
