import type { DoctorCheck } from "../../../shared/devices.js";
import { Icon } from "../Icons";
import { doctorCheckAction, doctorCounts } from "./model";
import type { DoctorView } from "./useDoctor";

const STATUS_WORDS: Readonly<Record<DoctorCheck["status"], string>> = {
  ok: "OK",
  warn: "WARN",
  fail: "FAIL",
};

export function DoctorSection({ name, doctor }: { readonly name: string; readonly doctor: DoctorView }) {
  const counts = doctorCounts(doctor.checks);
  const busy = doctor.busy;

  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Doctor</h1>
          <p className="dw-page-sub">
            Checks for {name}. Fix what you can, or run a check again after changing something yourself.
          </p>
        </div>
        <div className="dw-actions">
          <button type="button" className="btn sm" disabled={doctor.loading || busy.size > 0} onClick={doctor.reload}>
            {doctor.loading ? "Checking" : "Check again"}
          </button>
        </div>
      </header>

      {doctor.message !== undefined && (
        <p className={doctor.message.ok ? "dw-success" : "dw-error"} role="status">
          {doctor.message.text}
        </p>
      )}

      <div className="dw-doctor-layout">
        <section className="dw-check-section" aria-label="Doctor checks">
          {doctor.error !== undefined && (
            <p className="dw-error" role="alert">
              {doctor.error}
            </p>
          )}
          {doctor.loading && doctor.checks.length === 0 ? (
            <div className="dw-empty">
              <strong>Running checks for {name}</strong>
              <span>This reads settings on the device and never changes them.</span>
            </div>
          ) : doctor.checks.length === 0 ? (
            <div className="dw-empty">
              <strong>No checks reported</strong>
              <span>Check that the device is connected, then try Check again.</span>
            </div>
          ) : (
            <ul className="dw-check-list">
              {doctor.checks.map((check) => {
                const action = doctorCheckAction(check);
                const working = busy.has(check.id);
                return (
                  <li key={check.id} className="dw-check">
                    <span className={`dw-check-icon ${check.status}`} aria-hidden="true">
                      {check.status === "ok" ? (
                        <Icon name="check" size="sm" />
                      ) : check.status === "warn" ? (
                        <Icon name="info" size="sm" />
                      ) : (
                        <Icon name="x" size="sm" />
                      )}
                    </span>
                    <div className="dw-check-copy">
                      <h2 className="dw-check-title">
                        <span>{check.title}</span>
                        <span className={`dw-check-status ${check.status}`}>{STATUS_WORDS[check.status]}</span>
                      </h2>
                      <p className="dw-check-text">{check.explanation}</p>
                    </div>
                    {action === "fix" && check.fixActionId !== undefined && (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={working}
                        title="Applies this setting change on the device. You click every fix."
                        onClick={() => void doctor.fixOne(check.id, check.fixActionId ?? "")}
                      >
                        {working ? "Fixing" : "Fix"}
                      </button>
                    )}
                    {action === "check_again" && (
                      <button
                        type="button"
                        className="btn sm"
                        disabled={working}
                        title="Run this check again after you fix the setting elsewhere."
                        onClick={() => void doctor.checkOne(check.id)}
                      >
                        {working ? "Checking" : "Check again"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="dw-side-card" aria-label="Doctor status">
          <span className="dw-label">Status</span>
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
          {counts.fixable > 0 && (
            <button
              type="button"
              className="btn sm primary block"
              disabled={doctor.loading || busy.size > 0}
              onClick={() => void doctor.fixAll()}
            >
              {busy.size > 0 ? "Applying fixes" : `Fix all (${counts.fixable})`}
            </button>
          )}
          <p className="dw-note">Fixes change settings on {name} only, and each one needs your click.</p>
          <p className="dw-note">
            Checks with no Fix button need a change outside Ghosthands. Fix that, then press Check again.
          </p>
        </aside>
      </div>
    </div>
  );
}
