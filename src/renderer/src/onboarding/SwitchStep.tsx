import { useCallback, useState } from "react";
import type { DoctorCheck } from "../../../shared/devices.js";
import { isValidIpv4, type SwitchCapabilities } from "../../../shared/switch.js";
import { Icon } from "../Icons";
import {
  SETUP_SWITCH_BAN_TEXT,
  buildSwitchRows,
  type SwitchRowId,
  type SwitchSetupRow,
} from "./setupDetection";
import { WarningIcon } from "./SetupIcons";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function SwitchStep() {
  const [ip, setIp] = useState("");
  const [checks, setChecks] = useState<readonly DoctorCheck[]>([]);
  const [capabilities, setCapabilities] = useState<SwitchCapabilities>();
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [expanded, setExpanded] = useState<SwitchRowId>();
  const [busyRow, setBusyRow] = useState<string>();
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();

  const check = useCallback(async (rawIp: string, announce = true): Promise<void> => {
    const target = rawIp.trim();
    if (!isValidIpv4(target)) {
      setMessage({ ok: false, text: "Enter the console's IP address, such as 192.168.1.50." });
      return;
    }
    setChecking(true);
    if (announce) setMessage(undefined);
    try {
      const [list, caps] = await Promise.all([
        window.ghosthands.doctorList({ kind: "switch", id: target }),
        window.ghosthands.switchProbe(target),
      ]);
      setChecks(list.checks);
      setCapabilities(caps);
      setChecked(true);
    } catch (error) {
      setChecks([]);
      setCapabilities(undefined);
      setChecked(true);
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setChecking(false);
    }
  }, []);

  const installProject = async (project: "atmosphere" | "hekate"): Promise<void> => {
    const target = ip.trim();
    if (target === "" || busyRow !== undefined) return;
    setBusyRow(project);
    setMessage(undefined);
    try {
      let outcome = await window.ghosthands.switchSdInstall(project);
      if (!outcome.ok && /folder/i.test(outcome.error)) {
        const picked = await window.ghosthands.switchChooseFolder();
        if (!picked.ok) {
          setMessage({ ok: false, text: picked.cancelled === true ? "No folder was chosen." : picked.error });
          return;
        }
        outcome = await window.ghosthands.switchSdInstall(project);
      }
      if (outcome.ok) {
        await check(target, false);
        setMessage({ ok: true, text: outcome.message });
      } else {
        setMessage({ ok: false, text: outcome.error });
      }
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setBusyRow(undefined);
    }
  };

  const installHomebrew = async (): Promise<void> => {
    const target = ip.trim();
    if (target === "" || busyRow !== undefined) return;
    setBusyRow("homebrew");
    setMessage(undefined);
    try {
      let outcome = await window.ghosthands.switchHbmenuFix(target);
      if (!outcome.ok && /folder/i.test(outcome.message)) {
        const picked = await window.ghosthands.switchChooseFolder();
        if (!picked.ok) {
          setMessage({ ok: false, text: picked.cancelled === true ? "No folder was chosen." : picked.error });
          return;
        }
        outcome = await window.ghosthands.switchHbmenuFix(target);
      }
      if (outcome.ok) {
        await check(target, false);
        setMessage({ ok: true, text: outcome.message });
      } else {
        setMessage({ ok: false, text: outcome.message });
      }
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setBusyRow(undefined);
    }
  };

  const openHomebrew = async (): Promise<void> => {
    const target = ip.trim();
    if (target === "" || busyRow !== undefined) return;
    setBusyRow("homebrew");
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchOpenHbmenu(target);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (error) {
      setMessage({ ok: false, text: errorText(error) });
    } finally {
      setBusyRow(undefined);
    }
  };

  const onInstall = (row: SwitchSetupRow): void => {
    if (busyRow !== undefined) return;
    switch (row.id) {
      case "atmosphere":
        void installProject("atmosphere");
        break;
      case "hekate":
        void installProject("hekate");
        break;
      case "homebrew":
        void installHomebrew();
        break;
      default:
        setExpanded((current) => (current === row.id ? undefined : row.id));
        setMessage({
          ok: true,
          text: "Copy this module from its official release to the SD card, then click Check again.",
        });
        break;
    }
  };

  const rows = buildSwitchRows(checked ? checks : [], checked ? capabilities : undefined, ip);
  const consoleFound =
    checked &&
    (checks.some((checkItem) => checkItem.status === "ok") ||
      capabilities?.probe.sysBotbaseVersion !== undefined ||
      capabilities?.probe.atmosphereVersion !== undefined ||
      capabilities?.probe.ftpd === true ||
      (capabilities?.probe.sysDvrModes?.length ?? 0) > 0);

  return (
    <div className="setup-switch">
      <div className="setup-card setup-switch-ip-card">
        <label className="setup-field setup-switch-ip-field">
          <span className="setup-field-label">Console IP</span>
          <input
            className="setup-input mono setup-switch-ip-input"
            type="text"
            inputMode="decimal"
            value={ip}
            placeholder="192.168.1.42"
            maxLength={15}
            autoComplete="off"
            onChange={(event) => setIp(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void check(ip);
              }
            }}
          />
        </label>
        <button type="button" className="btn" disabled={checking} onClick={() => void check(ip)}>
          {checking ? "Checking" : "Check again"}
        </button>
        <span className="setup-switch-status">
          {checking ? (
            <span className="setup-chip off">Checking</span>
          ) : !checked ? (
            <span className="setup-chip off">Not checked</span>
          ) : consoleFound ? (
            <span className="setup-chip ok">
              <Icon name="wifi" size="xs" />
              Console found
            </span>
          ) : (
            <span className="setup-chip warn">Console not found</span>
          )}
        </span>
      </div>

      <div className="setup-card setup-switch-list">
        <ul className="setup-switch-rows">
          {rows.map((row) => (
            <li key={row.id} className="setup-switch-row">
              <span
                className={`setup-row-icon ${
                  row.found === true ? "ok" : row.found === false ? "warn" : "off"
                }`}
              >
                {row.found === true ? (
                  <Icon name="check" size="sm" />
                ) : row.found === false ? (
                  <WarningIcon size={14} />
                ) : (
                  <Icon name="info" size="sm" />
                )}
              </span>
              <div className="setup-switch-copy">
                <span className="setup-row-title">{row.title}</span>
                <span className="setup-row-detail">{row.detail}</span>
              </div>
              {row.found === true ? (
                <span className="setup-chip ok">Found</span>
              ) : row.found === false ? (
                <span className="setup-chip warn">Missing</span>
              ) : (
                <span className="setup-chip off">Not checked</span>
              )}
              {row.found === undefined ? null : row.action === "open-homebrew" ? (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busyRow !== undefined}
                  onClick={() => void openHomebrew()}
                >
                  {busyRow === "homebrew" ? "Opening" : "Open homebrew menu"}
                </button>
              ) : row.action === "howto" ? (
                <button
                  type="button"
                  className="btn"
                  aria-expanded={expanded === row.id}
                  onClick={() => setExpanded((current) => (current === row.id ? undefined : row.id))}
                >
                  How to
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busyRow !== undefined}
                  onClick={() => onInstall(row)}
                >
                  {busyRow === row.id ? "Installing" : "Install"}
                </button>
              )}
              {expanded === row.id && <p className="setup-switch-explanation">{row.explanation}</p>}
            </li>
          ))}
        </ul>
      </div>

      {message !== undefined && (
        <p className={message.ok ? "setup-message ok" : "setup-message error"} role="status">
          {message.text}
        </p>
      )}

      <div className="setup-ban-banner">
        <WarningIcon size={16} />
        <span>{SETUP_SWITCH_BAN_TEXT}</span>
      </div>
    </div>
  );
}
