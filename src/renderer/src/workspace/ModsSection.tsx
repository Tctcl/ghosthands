import { useCallback, useEffect, useState } from "react";
import type { DoctorCheck } from "../../../shared/devices.js";
import {
  SWITCH_ONLINE_BAN_WARNING,
  type SwitchCapabilities,
  type SwitchPickedFile,
  type SwitchProject,
  type SwitchUpdateCheck,
} from "../../../shared/switch.js";
import { Icon } from "../Icons";
import { formatBytes, relativeInsideFolder } from "./model";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function updateChip(status: "available" | "current" | "unknown" | undefined): {
  readonly label: string;
  readonly tone: string;
} {
  if (status === "available") return { label: "Update available", tone: "warn" };
  if (status === "current") return { label: "Current", tone: "ok" };
  return { label: "Latest unknown", tone: "" };
}

export function ModsSection({
  serial,
  name,
  isSwitch,
  reachable,
  capabilities,
  checks,
  switchFolder,
  onSwitchFolderChosen,
  onDeviceRefresh,
}: {
  readonly serial: string;
  readonly name: string;
  readonly isSwitch: boolean;
  readonly reachable: boolean;
  readonly capabilities: SwitchCapabilities | undefined;
  readonly checks: readonly DoctorCheck[];
  readonly switchFolder: string | undefined;
  readonly onSwitchFolderChosen: (path: string) => void;
  readonly onDeviceRefresh: () => void;
}) {
  const [release, setRelease] = useState<SwitchUpdateCheck>();
  const [releaseLoading, setReleaseLoading] = useState(true);
  const [releaseError, setReleaseError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [sigMode, setSigMode] = useState<"file" | "url">("file");
  const [sigPath, setSigPath] = useState("");
  const [sigUrl, setSigUrl] = useState("");
  const [pickedFiles, setPickedFiles] = useState<readonly SwitchPickedFile[]>([]);

  useEffect(() => {
    if (!isSwitch) return;
    let cancelled = false;
    window.ghosthands.switchReleaseCheck(serial).then(
      (next) => {
        if (cancelled) return;
        setRelease(next);
        setReleaseLoading(false);
        setReleaseError(next.errors.length > 0 ? next.errors.join(" ") : undefined);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setReleaseError(errorText(cause));
        setReleaseLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isSwitch, serial]);

  const chooseFolder = useCallback(async (): Promise<boolean> => {
    const outcome = await window.ghosthands.switchChooseFolder();
    if (outcome.ok) {
      onSwitchFolderChosen(outcome.path);
      setMessage({ ok: true, text: `SD folder set to ${outcome.path}.` });
      return true;
    }
    if (outcome.cancelled !== true) setMessage({ ok: false, text: outcome.error });
    return false;
  }, [onSwitchFolderChosen]);

  const install = async (project: SwitchProject): Promise<void> => {
    if (switchFolder === undefined) {
      const chosen = await chooseFolder();
      if (!chosen) return;
    }
    const label = project === "atmosphere" ? "Atmosphere" : "Hekate";
    setBusy(project);
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchSdInstall(project);
      setMessage({
        ok: outcome.ok,
        text: outcome.ok ? `${outcome.message} ${label} ${outcome.version}.` : outcome.error,
      });
      if (outcome.ok) onDeviceRefresh();
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  const openHbmenu = async (): Promise<void> => {
    setBusy("hbmenu");
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchOpenHbmenu(serial);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  const chooseSigFile = async (): Promise<void> => {
    setMessage(undefined);
    if (switchFolder === undefined) {
      setMessage({ ok: false, text: "Choose the SD folder first so Ghosthands can check the zip is inside it." });
      return;
    }
    try {
      const outcome = await window.ghosthands.switchChooseInstallFiles();
      if (!outcome.ok) {
        if (outcome.cancelled !== true) setMessage({ ok: false, text: outcome.error });
        return;
      }
      const first = outcome.files[0];
      if (first === undefined) return;
      const relative = relativeInsideFolder(switchFolder, first.path);
      if (relative === undefined) {
        setMessage({
          ok: false,
          text: "That file is outside the chosen SD folder. Put the sigpatch zip inside the folder you chose, or use a URL.",
        });
        return;
      }
      setSigPath(relative);
      setMessage({ ok: true, text: `Selected ${relative} inside the chosen folder.` });
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    }
  };

  const installSigpatches = async (): Promise<void> => {
    if (switchFolder === undefined) {
      setMessage({ ok: false, text: "Choose the SD folder first." });
      return;
    }
    if (sigMode === "file" && sigPath.trim() === "") return;
    if (sigMode === "url" && sigUrl.trim() === "") return;
    setBusy("sigpatch");
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchInstallSigpatches({
        host: serial,
        ...(sigMode === "file" ? { localPath: sigPath.trim() } : { url: sigUrl.trim() }),
      });
      if (outcome.ok) {
        const meta = outcome.metadata;
        const target =
          meta.atmosphereVersion === undefined
            ? ""
            : ` Targets Atmosphere ${meta.atmosphereVersion}${meta.firmwareVersion === undefined ? "" : ` and firmware ${meta.firmwareVersion}`}.`;
        setMessage({ ok: true, text: `${outcome.message}${target}` });
        setSigPath("");
        setSigUrl("");
        onDeviceRefresh();
      } else {
        setMessage({ ok: false, text: outcome.error });
      }
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  const chooseInstallFiles = async (): Promise<void> => {
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchChooseInstallFiles();
      if (outcome.ok) {
        setPickedFiles(outcome.files);
        setMessage({
          ok: true,
          text: `Selected ${outcome.files.length} file${outcome.files.length === 1 ? "" : "s"} for network install.`,
        });
      } else if (outcome.cancelled !== true) {
        setMessage({ ok: false, text: outcome.error });
      }
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    }
  };

  const networkInstall = async (): Promise<void> => {
    setBusy("network");
    setMessage(undefined);
    try {
      const outcome = await window.ghosthands.switchNetworkInstall(serial);
      setMessage(outcome.ok ? { ok: true, text: outcome.message } : { ok: false, text: outcome.error });
    } catch (cause) {
      setMessage({ ok: false, text: errorText(cause) });
    } finally {
      setBusy(undefined);
    }
  };

  if (!isSwitch) {
    return (
      <div className="dw-page">
        <header className="dw-page-head">
          <div className="dw-page-copy">
            <h1 className="dw-page-title">Mods</h1>
            <p className="dw-page-sub">Custom firmware and mod tools for {name}.</p>
          </div>
        </header>
        <section className="dw-card">
          <h2 className="dw-card-title">Android mod tools are not built yet</h2>
          <p className="dw-note">
            The 1.1 roadmap covers a bootloader and recovery wizard for Pixel phones: state checks, a typed unlock
            confirmation, factory images and Magisk from official releases. Every flash, unlock or wipe needs your click
            every time.
          </p>
        </section>
      </div>
    );
  }

  const hbmenuCheck = checks.find((check) => check.id === "switch_hbmenu");
  const sysBotbaseReady = capabilities?.probe.sysBotbaseVersion !== undefined;
  const atmosphereStatus = updateChip(release?.updates.atmosphere);
  const hekateStatus = updateChip(release?.updates.hekate);
  const atmosphereVersion =
    release?.installed.atmosphereVersion ?? capabilities?.probe.atmosphereVersion ?? "Not detected";
  const hekateVersion = release?.installed.hekateVersion ?? "Not detected";
  const dvrModes = capabilities?.probe.sysDvrModes ?? [];

  return (
    <div className="dw-page">
      <header className="dw-page-head">
        <div className="dw-page-copy">
          <h1 className="dw-page-title">Mods</h1>
          <p className="dw-page-sub">
            Custom firmware and homebrew on {name}. Updates come from GitHub releases; you choose every package.
          </p>
        </div>
        <div className="dw-actions">
          {switchFolder === undefined ? (
            <button type="button" className="btn sm" disabled={busy !== undefined} onClick={() => void chooseFolder()}>
              Choose SD folder
            </button>
          ) : (
            <span className="dw-chip device" title={switchFolder}>
              SD folder chosen
            </span>
          )}
        </div>
      </header>

      {switchFolder === undefined && (
        <p className="dw-note">Choose the Switch SD card folder on this PC before installing Atmosphere, Hekate or sigpatches.</p>
      )}
      {message !== undefined && (
        <p className={message.ok ? "dw-success" : "dw-error"} role="status">
          {message.text}
        </p>
      )}

      <div className="dw-mod-grid">
        <article className="dw-mod-card" aria-label="Atmosphere">
          <div className="dw-card-head">
            <span className="dw-label">Atmosphere</span>
            <span className={`dw-chip ${atmosphereStatus.tone}`}>{atmosphereStatus.label}</span>
          </div>
          <span className="dw-mod-version">{atmosphereVersion}</span>
          <span className="dw-mod-meta">
            {release?.atmosphere === undefined
              ? releaseLoading
                ? "Checking GitHub releases."
                : (releaseError ?? "Latest release not known.")
              : `GitHub release ${release.atmosphere.version}${release.atmosphere.publishedAt === undefined ? "" : ` · ${release.atmosphere.publishedAt.slice(0, 10)}`}`}
          </span>
          <div className="dw-mod-foot">
            <button
              type="button"
              className="btn sm primary"
              disabled={busy !== undefined}
              onClick={() => void install("atmosphere")}
            >
              {busy === "atmosphere" ? "Installing" : switchFolder === undefined ? "Install" : "Update"}
            </button>
            <span className="dw-note">GitHub releases</span>
          </div>
        </article>

        <article className="dw-mod-card" aria-label="Hekate">
          <div className="dw-card-head">
            <span className="dw-label">Hekate</span>
            <span className={`dw-chip ${hekateStatus.tone}`}>{hekateStatus.label}</span>
          </div>
          <span className="dw-mod-version">{hekateVersion}</span>
          <span className="dw-mod-meta">
            {release?.hekate === undefined
              ? releaseLoading
                ? "Checking GitHub releases."
                : (releaseError ?? "Latest release not known.")
              : `GitHub release ${release.hekate.version}${release.hekate.publishedAt === undefined ? "" : ` · ${release.hekate.publishedAt.slice(0, 10)}`}`}
          </span>
          <div className="dw-mod-foot">
            <button
              type="button"
              className="btn sm primary"
              disabled={busy !== undefined}
              onClick={() => void install("hekate")}
            >
              {busy === "hekate" ? "Installing" : switchFolder === undefined ? "Install" : "Update"}
            </button>
            <span className="dw-note">Bootloader and payloads</span>
          </div>
        </article>
      </div>

      <div className="dw-grid-2">
        <section className="dw-card" aria-labelledby="dw-sigpatch-title">
          <div>
            <span className="dw-label">Sigpatch package</span>
            <h2 id="dw-sigpatch-title" className="dw-card-title">
              Choose a package you already have
            </h2>
          </div>
          <p className="dw-note">
            Ghosthands checks it matches Atmosphere and firmware, and warns before updates. No built-in source, no keys,
            no shop links.
          </p>
          <div className="dw-segmented" role="group" aria-label="Sigpatch package source">
            <button type="button" aria-pressed={sigMode === "file"} onClick={() => setSigMode("file")}>
              File in SD folder
            </button>
            <button type="button" aria-pressed={sigMode === "url"} onClick={() => setSigMode("url")}>
              HTTPS URL
            </button>
          </div>
          {sigMode === "file" ? (
            <div className="dw-field-row">
              <label className="dw-field">
                Zip path inside the chosen SD folder
                <input
                  className="input"
                  type="text"
                  value={sigPath}
                  placeholder="sigpatches/patch.zip"
                  disabled={busy !== undefined}
                  onChange={(event) => setSigPath(event.target.value)}
                />
              </label>
              <button type="button" className="btn sm" disabled={busy !== undefined} onClick={() => void chooseSigFile()}>
                Choose file
              </button>
            </div>
          ) : (
            <div className="dw-field-row">
              <label className="dw-field">
                HTTPS URL of the sigpatch zip
                <input
                  className="input"
                  type="url"
                  value={sigUrl}
                  placeholder="https://example.com/sigpatches.zip"
                  disabled={busy !== undefined}
                  onChange={(event) => setSigUrl(event.target.value)}
                />
              </label>
            </div>
          )}
          <div className="dw-actions">
            <button
              type="button"
              className="btn sm primary"
              disabled={
                busy !== undefined ||
                switchFolder === undefined ||
                (sigMode === "file" ? sigPath.trim() === "" : sigUrl.trim() === "")
              }
              onClick={() => void installSigpatches()}
            >
              {busy === "sigpatch" ? "Installing" : "Install package"}
            </button>
            <span className="dw-note">{sigMode === "file" ? "Or pick a file inside the folder you chose." : "Downloads over HTTPS only."}</span>
          </div>
          {release?.patchWarning !== undefined && <p className="dw-note">{release.patchWarning}</p>}
        </section>

        <div className="dw-form">
          <section className="dw-card" aria-labelledby="dw-hbmenu-title">
            <div className="dw-card-head">
              <h2 id="dw-hbmenu-title" className="dw-label">
                Homebrew menu
              </h2>
              <span className={`dw-chip ${hbmenuCheck?.status === "ok" ? "ok" : "warn"}`}>
                {hbmenuCheck?.status === "ok" ? "hbmenu.nro found" : "hbmenu.nro missing"}
              </span>
            </div>
            <p className="dw-note">{hbmenuCheck?.explanation ?? "Checking homebrew menu files."}</p>
            <button
              type="button"
              className="btn primary"
              disabled={!sysBotbaseReady || busy !== undefined}
              title={!sysBotbaseReady ? "Install sys-botbase on the Switch first." : "Hold R while launching the last game."}
              onClick={() => void openHbmenu()}
            >
              <Icon name="play" size="sm" />
              {busy === "hbmenu" ? "Opening" : "Open homebrew menu"}
            </button>
            <p className="dw-note">Launching uses title takeover. Close any running game first.</p>
          </section>

          <section className="dw-card" aria-labelledby="dw-modules-title">
            <h2 id="dw-modules-title" className="dw-label">
              Modules
            </h2>
            <ul className="dw-status-list">
              <li className="dw-status-row">
                <span className="dw-status-name">
                  <span className={`dw-dot ${sysBotbaseReady ? "ok" : "warn"}`} aria-hidden="true" />
                  sys-botbase
                </span>
                <span className="dw-status-value">{capabilities?.probe.sysBotbaseVersion ?? "Missing"}</span>
              </li>
              <li className="dw-status-row">
                <span className="dw-status-name">
                  <span className={`dw-dot ${dvrModes.length > 0 ? "ok" : "warn"}`} aria-hidden="true" />
                  SysDVR
                </span>
                <span className="dw-status-value">{dvrModes.length > 0 ? dvrModes.join(", ") : "Missing"}</span>
              </li>
              <li className="dw-status-row">
                <span className="dw-status-name">
                  <span className={`dw-dot ${capabilities?.probe.ftpd === true ? "ok" : "warn"}`} aria-hidden="true" />
                  ftpd
                </span>
                <span className="dw-status-value">{capabilities?.probe.ftpd === true ? "Reachable" : "Missing"}</span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <section className="dw-card" aria-labelledby="dw-network-title">
        <div className="dw-card-head">
          <div>
            <span className="dw-label">Game files</span>
            <h2 id="dw-network-title" className="dw-card-title">
              Network install to Awoo Installer or TinWoo
            </h2>
          </div>
          <span className="dw-chip">NSP · NSZ · XCI · XCZ</span>
        </div>
        <p className="dw-note">
          Pick the game files on this PC, then install them over the local network. Keep Awoo Installer or TinWoo open on
          its network install screen.
        </p>
        <div className="dw-actions">
          <button type="button" className="btn sm" disabled={busy !== undefined} onClick={() => void chooseInstallFiles()}>
            Choose files
          </button>
          <button
            type="button"
            className="btn sm primary"
            disabled={!reachable || busy !== undefined || pickedFiles.length === 0}
            onClick={() => void networkInstall()}
          >
            {busy === "network" ? "Serving files" : "Install over network"}
          </button>
        </div>
        {pickedFiles.length > 0 && (
          <ul className="dw-result-list">
            {pickedFiles.map((file) => (
              <li key={file.path} className="dw-result-item">
                {file.name} · {formatBytes(file.size)}
              </li>
            ))}
          </ul>
        )}
        <div className="dw-warning" role="note">
          <span className="dw-dot warn" aria-hidden="true" />
          <span>{SWITCH_ONLINE_BAN_WARNING}</span>
        </div>
      </section>
    </div>
  );
}
