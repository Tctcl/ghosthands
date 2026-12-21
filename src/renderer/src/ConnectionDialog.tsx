import { useEffect, useState } from "react";
import type { DeviceListResult } from "../../shared/api.js";
import { diagnoseConnection } from "../../shared/connection.js";
import { displayName, type Device } from "../../shared/devices.js";
import type { DeviceHealth, HealthTransport } from "../../shared/health.js";
import type { WifiDevice } from "../../shared/wifi.js";

function transportLabel(transport: HealthTransport): string {
  switch (transport) {
    case "usb":
      return "USB";
    case "wifi":
      return "Wi-Fi";
    case "emulator":
      return "Emulator";
  }
}

function screenText(health: DeviceHealth): string {
  const wake = health.screen.wakefulness ?? "Wakefulness unknown";
  if (health.screen.locked === true) return `${wake}, lock screen showing`;
  if (health.screen.locked === false) return `${wake}, not locked`;
  return wake;
}

function batteryText(health: DeviceHealth): string {
  const level = health.battery.level;
  const temperature = health.battery.temperatureCelsius;
  const parts: string[] = [];
  if (level !== undefined) parts.push(`${level}%`);
  if (temperature !== undefined) parts.push(`${temperature.toFixed(1)} °C`);
  if (health.battery.charging === true) parts.push("charging");
  return parts.length === 0 ? "Unknown" : parts.join(", ");
}

/** Preflight diagnostics, per-device health and remembered Wi-Fi devices. */
export function ConnectionDialog({
  devices,
  result,
  health,
  onRefresh,
  onClose,
  embedded = false,
}: {
  devices: readonly Device[];
  result: DeviceListResult | undefined;
  health: readonly DeviceHealth[];
  onRefresh: () => void;
  onClose: () => void;
  /** Rendered inside the settings page instead of as its own dialog. */
  embedded?: boolean;
}) {
  const [platform, setPlatform] = useState<string>();
  const [wifiDevices, setWifiDevices] = useState<readonly WifiDevice[]>();
  const [wifiError, setWifiError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.adbSetupInfo().then(
      (info) => {
        if (!cancelled) setPlatform(info.platform);
      },
      () => {
        if (!cancelled) setPlatform("linux");
      },
    );
    void window.ghosthands.listWifiDevices().then(
      (list) => {
        if (!cancelled) setWifiDevices(list);
      },
      (error: unknown) => {
        if (!cancelled) setWifiError(error instanceof Error ? error.message : String(error));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const platformName =
    platform ?? (/Windows/i.test(navigator.userAgent) ? "win32" : /Mac/i.test(navigator.userAgent) ? "darwin" : "linux");
  const diagnostics = diagnoseConnection({
    ...(result?.ok === false ? { adbError: result.error } : {}),
    devices,
    wifiDevices: wifiDevices ?? [],
    platform: platformName,
  });

  const deviceName = (serial: string): string => {
    const device = devices.find((candidate) => candidate.serial === serial);
    return device === undefined ? serial : displayName(device);
  };

  const checkAgain = (): void => {
    onRefresh();
    void window.ghosthands.listWifiDevices().then(
      (list) => setWifiDevices(list),
      (error: unknown) => setWifiError(error instanceof Error ? error.message : String(error)),
    );
  };

  const toggleWifi = async (address: string, enabled: boolean): Promise<void> => {
    setWifiError(undefined);
    try {
      setWifiDevices(await window.ghosthands.setWifiDeviceEnabled(address, enabled));
    } catch (error) {
      setWifiError(error instanceof Error ? error.message : String(error));
    }
  };

  const forgetWifi = async (address: string): Promise<void> => {
    setWifiError(undefined);
    try {
      setWifiDevices(await window.ghosthands.forgetWifiDevice(address));
    } catch (error) {
      setWifiError(error instanceof Error ? error.message : String(error));
    }
  };

  const body = (
    <div
      className={embedded ? "dialog embedded connection-dialog" : "dialog connection-dialog"}
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : true}
      aria-labelledby="connection-title"
    >
        <div className="connection-head">
          <h2 id="connection-title" className="heading">
            Check connection
          </h2>
          <button type="button" className="button compact" onClick={checkAgain}>
            Check again
          </button>
        </div>
        <p className="small muted">
          Common connection problems with next steps, the health of each device, and the Wi-Fi devices Ghosthands
          remembers.
        </p>

        <section className="connection-section" aria-label="Connection problems">
          <h3 className="label">Problems</h3>
          {result?.ok === false && <p className="small error-text">{result.error}</p>}
          {diagnostics.length === 0 ? (
            <p className="small">No connection problems found.</p>
          ) : (
            <ul className="diagnostic-list">
              {diagnostics.map((diagnostic, index) => (
                <li key={`${diagnostic.id}-${diagnostic.serial ?? index}`} className="diagnostic-card">
                  <strong>{diagnostic.title}</strong>
                  <p className="small">{diagnostic.detail}</p>
                  <ol className="diagnostic-steps small">
                    {diagnostic.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  {diagnostic.link !== undefined && (
                    <a className="doc-link small" href={diagnostic.link.url} target="_blank" rel="noreferrer">
                      {diagnostic.link.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="connection-section" aria-label="Device health">
          <h3 className="label">Devices</h3>
          {health.length === 0 ? (
            <p className="small muted">No devices reported by adb.</p>
          ) : (
            <ul className="health-list">
              {health.map((item) => (
                <li key={item.serial} className="health-card">
                  <div className="section-head">
                    <strong className="small">{deviceName(item.serial)}</strong>
                    <span className="small muted code">{item.serial}</span>
                  </div>
                  <dl className="health-facts small">
                    <dt>Connection</dt>
                    <dd>
                      {item.connected ? "Connected" : item.state} · {transportLabel(item.transport)}
                    </dd>
                    <dt>Screen</dt>
                    <dd>{screenText(item)}</dd>
                    <dt>Battery</dt>
                    <dd>{batteryText(item)}</dd>
                    {item.lastError !== undefined && (
                      <>
                        <dt>Last error</dt>
                        <dd className="error-text">{item.lastError}</dd>
                      </>
                    )}
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="connection-section" aria-label="Remembered Wi-Fi devices">
          <h3 className="label">Remembered Wi-Fi devices</h3>
          {wifiError !== undefined && (
            <p className="small error-text" role="alert">
              {wifiError}
            </p>
          )}
          {wifiDevices === undefined ? (
            <p className="small muted">Loading saved Wi-Fi devices.</p>
          ) : wifiDevices.length === 0 ? (
            <p className="small muted">
              No Wi-Fi devices saved yet. Pair a phone over Wi-Fi in Rescue mode, and Ghosthands remembers its address
              here.
            </p>
          ) : (
            <ul className="wifi-list">
              {wifiDevices.map((wifi) => (
                <li key={wifi.address} className="wifi-row">
                  <label className="small camera-check">
                    <input
                      type="checkbox"
                      checked={wifi.enabled}
                      onChange={(event) => void toggleWifi(wifi.address, event.target.checked)}
                    />
                    Reconnect automatically
                  </label>
                  <span className="code">{wifi.address}</span>
                  <button
                    type="button"
                    className="link-button danger"
                    onClick={() => void forgetWifi(wifi.address)}
                    aria-label={`Forget ${wifi.address}`}
                  >
                    Forget
                  </button>
                  {wifi.lastConnectedAt !== undefined && (
                    <span className="small muted wifi-error">
                      Last connected: {new Date(wifi.lastConnectedAt).toLocaleString()}
                    </span>
                  )}
                  {wifi.lastError !== undefined && (
                    <span className="small error-text wifi-error">{wifi.lastError}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {!embedded && (
          <div className="dialog-actions">
            <button type="button" className="button primary" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
  );
  return embedded ? body : <div className="dialog-backdrop" role="presentation">{body}</div>;
}
