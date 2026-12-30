import { platformLabel } from "../AdbSetup";
import { Icon } from "../Icons";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { DeviceListResult } from "../../../shared/api.js";
import {
  BRAND_GUIDES,
  brandGuide,
  wifiQrPayload,
  type ConnectAdbInfo,
  type ConnectBrand,
  type MdnsServicesResult,
  type QrPairResult,
  type UsbDetectResult,
} from "../../../shared/connect.js";
import { connectionKind, displayName, isReady } from "../../../shared/devices.js";
import { connectedPhoneNotice } from "../onboarding/setupDetection";
import { findWifiServiceForSerial, type WifiDevice } from "../../../shared/wifi.js";
import { generateQrCredentials } from "./credentials.js";
import { encodeQr, qrSvgPath } from "./qr.js";

type Tab = "wired" | "wireless";
type WiredState = "none" | "unauthorized" | "offline" | "ready";
type QrUiStatus = { readonly kind: "watching" | "pairing" | "paired" | "error"; readonly text: string };

const TABS: readonly Tab[] = ["wired", "wireless"];
const WIRED_STATES: readonly { readonly id: WiredState; readonly label: string }[] = [
  { id: "none", label: "No device" },
  { id: "unauthorized", label: "Unauthorized" },
  { id: "offline", label: "Offline" },
  { id: "ready", label: "Ready" },
];
const WATCHING_TEXT =
  "Watching for the phone. On the phone, open Settings, Developer options, Wireless debugging, then Pair device with QR code.";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function CheckMark() {
  return (
    <svg className="connect-check" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Overlay wizard for adding a phone with a cable or over Wi-Fi. Embedded renders it inline without its own modal shell. */
export function ConnectWizard({
  onClose,
  onOpenAdbSettings,
  onOpenRescue,
  embedded = false,
}: {
  readonly onClose: () => void;
  readonly onOpenAdbSettings?: () => void;
  readonly onOpenRescue?: () => void;
  readonly embedded?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("wired");

  const [adbInfo, setAdbInfo] = useState<ConnectAdbInfo>();
  const [devicesResult, setDevicesResult] = useState<DeviceListResult>();
  const [usbResult, setUsbResult] = useState<UsbDetectResult>();
  const [brandOverride, setBrandOverride] = useState<ConnectBrand>();
  const [checking, setChecking] = useState(false);

  const [credentials, setCredentials] = useState(generateQrCredentials);
  const [qrStatus, setQrStatus] = useState<QrUiStatus>({ kind: "watching", text: WATCHING_TEXT });
  const [mdns, setMdns] = useState<MdnsServicesResult>();
  const [pairingSeen, setPairingSeen] = useState<string>();

  const [pairCodeOpen, setPairCodeOpen] = useState(false);
  const [pairHost, setPairHost] = useState("");
  const [pairingPort, setPairingPort] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [connectPort, setConnectPort] = useState("");
  const [pairCodeBusy, setPairCodeBusy] = useState(false);
  const [pairCodeStatus, setPairCodeStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const [switchSerial, setSwitchSerial] = useState<string>();
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchStatus, setSwitchStatus] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [wifiDevices, setWifiDevices] = useState<readonly WifiDevice[]>([]);
  const [wifiError, setWifiError] = useState<string>();
  const [foundBusy, setFoundBusy] = useState<string>();
  const [foundStatus, setFoundStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const [manualAddress, setManualAddress] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [manualStatus, setManualStatus] = useState<{ readonly ok: boolean; readonly text: string }>();
  const [rawOutput, setRawOutput] = useState("");

  const appendRaw = useCallback((text: string | undefined): void => {
    if (text === undefined) return;
    const trimmed = text.trim();
    if (trimmed === "") return;
    setRawOutput((previous) => {
      const next = previous === "" ? trimmed : `${previous}\n${trimmed}`;
      return next.length > 12_000 ? next.slice(next.length - 12_000) : next;
    });
  }, []);

  const refreshDevices = useCallback(async (): Promise<void> => {
    try {
      setDevicesResult(await window.ghosthands.listDevices());
    } catch (error) {
      setDevicesResult({ ok: false, error: errorText(error) });
    }
  }, []);

  const refreshUsb = useCallback(async (): Promise<void> => {
    try {
      setUsbResult(await window.ghosthands.connectUsbDevices());
    } catch (error) {
      setUsbResult({ ok: false, error: errorText(error), raw: "" });
    }
  }, []);

  const refreshWifiDevices = useCallback(async (): Promise<void> => {
    try {
      setWifiDevices(await window.ghosthands.listWifiDevices());
      setWifiError(undefined);
    } catch (error) {
      setWifiError(errorText(error));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const info = await window.ghosthands.connectAdbInfo();
        if (!cancelled) setAdbInfo(info);
      } catch (error) {
        if (!cancelled) setAdbInfo({ adbPath: "", platform: "unknown", error: errorText(error) });
      }
      try {
        const devices = await window.ghosthands.listDevices();
        if (!cancelled) setDevicesResult(devices);
      } catch (error) {
        if (!cancelled) setDevicesResult({ ok: false, error: errorText(error) });
      }
      try {
        const usb = await window.ghosthands.connectUsbDevices();
        if (!cancelled) setUsbResult(usb);
      } catch (error) {
        if (!cancelled) setUsbResult({ ok: false, error: errorText(error), raw: "" });
      }
      try {
        const wifi = await window.ghosthands.listWifiDevices();
        if (!cancelled) setWifiDevices(wifi);
      } catch (error) {
        if (!cancelled) setWifiError(errorText(error));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Watch adb devices while the wizard is open so the wired steps advance on their own.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      try {
        const next = await window.ghosthands.listDevices();
        if (!cancelled) setDevicesResult(next);
      } catch (error) {
        if (!cancelled) setDevicesResult({ ok: false, error: errorText(error) });
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 1500);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // USB vendor detection runs only on the wired tab, since Windows starts PowerShell.
  useEffect(() => {
    if (tab !== "wired") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      try {
        const next = await window.ghosthands.connectUsbDevices();
        if (!cancelled) setUsbResult(next);
      } catch (error) {
        if (!cancelled) setUsbResult({ ok: false, error: errorText(error), raw: "" });
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 2500);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab]);

  const usbDevices = usbResult?.ok === true ? usbResult.devices : [];
  const detectedBrand = usbDevices[0]?.brand;
  const brand: ConnectBrand = brandOverride ?? detectedBrand ?? "google";

  // Watch adb mDNS services for the QR pairing name, pair, then connect.
  useEffect(() => {
    if (tab !== "wireless") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let finished = false;
    const poll = async (): Promise<void> => {
      if (cancelled) return;
      try {
        const result = await window.ghosthands.connectMdnsServices();
        if (cancelled) return;
        setMdns(result);
        appendRaw(result.raw);
        if (!result.ok) {
          setQrStatus({ kind: "error", text: `${result.error} Check Advanced for the adb path.` });
        } else {
          const pairing = result.services.find(
            (service) => service.type === "_adb-tls-pairing._tcp" && service.name === credentials.name,
          );
          setPairingSeen(pairing?.address);
          if (pairing !== undefined && !busy && !finished) {
            busy = true;
            setQrStatus({ kind: "pairing", text: `Found the phone at ${pairing.address}. Pairing now.` });
            const outcome: QrPairResult = await window.ghosthands.connectQrPair({
              name: credentials.name,
              password: credentials.password,
            });
            if (cancelled) return;
            appendRaw(outcome.raw);
            if (outcome.status === "paired") {
              finished = true;
              setQrStatus({ kind: "paired", text: outcome.message });
              void refreshDevices();
              void refreshWifiDevices();
              return;
            }
            if (outcome.status === "error") {
              finished = true;
              setQrStatus({ kind: "error", text: outcome.error });
              return;
            }
            setQrStatus({ kind: "watching", text: outcome.message });
            busy = false;
          } else if (pairing === undefined && !busy && !finished) {
            setQrStatus((previous) =>
              previous.kind === "error" || previous.kind === "pairing" ? { kind: "watching", text: WATCHING_TEXT } : previous,
            );
          }
        }
      } catch (error) {
        if (!cancelled) setQrStatus({ kind: "error", text: errorText(error) });
      }
      if (!cancelled && !finished) timer = setTimeout(() => void poll(), 1200);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab, credentials.name, credentials.password, appendRaw, refreshDevices, refreshWifiDevices]);

  useEffect(() => {
    if (embedded) return;
    const dialog = dialogRef.current;
    dialog?.focus();
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (root === null) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>('button, input, select, summary, a[href], [tabindex]:not([tabindex="-1"])'),
      ).filter((element) => !element.hasAttribute("disabled") && element.offsetParent !== null);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first === undefined || last === undefined) return;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, embedded]);

  const devices = devicesResult?.ok === true ? devicesResult.devices : [];
  const readyNotice = connectedPhoneNotice(devices);
  const platform =
    adbInfo?.platform ?? (/Windows/i.test(navigator.userAgent) ? "win32" : /Mac/i.test(navigator.userAgent) ? "darwin" : "linux");
  const usbAdbDevices = devices.filter((device) => connectionKind(device) === "usb");
  const readyUsbDevices = usbAdbDevices.filter(isReady);
  const wiredState: WiredState = usbAdbDevices.some(isReady)
    ? "ready"
    : usbAdbDevices.some((device) => device.state === "unauthorized")
      ? "unauthorized"
      : usbAdbDevices.length > 0
        ? "offline"
        : "none";
  const guide = brandGuide(brand);
  const currentIndex = WIRED_STATES.findIndex((state) => state.id === wiredState);

  let wiredMessage: string;
  if (devicesResult?.ok === false) {
    wiredMessage = `${devicesResult.error} Check Advanced for the adb path.`;
  } else if (wiredState === "unauthorized") {
    wiredMessage = "Look at the phone and tap Allow USB debugging. Choose Always allow from this computer. This panel moves on by itself.";
  } else if (wiredState === "offline") {
    wiredMessage = "The phone is listed but isn't answering. Re-plug the USB cable, turn USB debugging off and on, and try another USB port.";
  } else if (readyNotice !== undefined) {
    wiredMessage = `${readyNotice.sentence} ${readyNotice.detail}`;
  } else if (usbDevices.length > 0) {
    wiredMessage = "The phone is plugged in. Unlock it and finish the steps on the phone; this panel moves on by itself when adb sees it.";
  } else {
    wiredMessage = "Plug in an Android phone with a USB cable that carries data, unlock the phone, and turn on USB debugging.";
  }

  const qr = useMemo(() => encodeQr(wifiQrPayload(credentials.name, credentials.password)), [credentials.name, credentials.password]);
  const qrPath = useMemo(() => qrSvgPath(qr), [qr]);
  const mdnsServices = mdns?.ok === true ? mdns.services : [];
  const connectService = mdnsServices.find(
    (service) => service.type === "_adb-tls-connect._tcp" && service.name === credentials.name,
  );
  const switchTarget = readyUsbDevices.find((device) => device.serial === switchSerial) ?? readyUsbDevices[0];

  const newQrCode = (): void => {
    setCredentials(generateQrCredentials());
    setQrStatus({ kind: "watching", text: WATCHING_TEXT });
    setPairingSeen(undefined);
  };

  const checkNow = async (): Promise<void> => {
    setChecking(true);
    await Promise.all([refreshDevices(), refreshUsb()]);
    setChecking(false);
  };

  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, current: Tab): void => {
    let next: Tab | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "ArrowDown") {
      next = current === "wired" ? "wireless" : "wired";
    } else if (event.key === "Home") {
      next = "wired";
    } else if (event.key === "End") {
      next = "wireless";
    }
    if (next === undefined) return;
    event.preventDefault();
    setTab(next);
    const parent = event.currentTarget.parentElement;
    const index = TABS.indexOf(next);
    parent?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
  };

  const submitPairCode = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsedPairingPort = Number(pairingPort);
    const parsedConnectPort = Number(connectPort);
    if (pairHost.trim() === "") {
      setPairCodeStatus({ ok: false, text: "Enter the phone's IP address." });
      return;
    }
    if (!/^\d{6}$/.test(pairCode.trim())) {
      setPairCodeStatus({ ok: false, text: "Enter the 6-digit pairing code from Wireless debugging." });
      return;
    }
    if (!Number.isInteger(parsedPairingPort) || parsedPairingPort < 1 || parsedPairingPort > 65535) {
      setPairCodeStatus({ ok: false, text: "Enter the pairing port, a number from 1 to 65535." });
      return;
    }
    if (!Number.isInteger(parsedConnectPort) || parsedConnectPort < 1 || parsedConnectPort > 65535) {
      setPairCodeStatus({ ok: false, text: "Enter the connect port, a number from 1 to 65535." });
      return;
    }
    setPairCodeBusy(true);
    setPairCodeStatus(undefined);
    try {
      const result = await window.ghosthands.pairWifi({
        host: pairHost.trim(),
        pairingPort: parsedPairingPort,
        code: pairCode.trim(),
        connectPort: parsedConnectPort,
      });
      if (result.ok) {
        setPairCodeStatus({
          ok: true,
          text: `${result.message} Ghosthands remembers this Wi-Fi device and reconnects it when it drops.`,
        });
        void refreshDevices();
        void refreshWifiDevices();
      } else {
        setPairCodeStatus({ ok: false, text: result.error });
      }
    } catch (error) {
      setPairCodeStatus({ ok: false, text: errorText(error) });
    } finally {
      setPairCodeBusy(false);
    }
  };

  const switchWifi = async (): Promise<void> => {
    if (switchTarget === undefined) return;
    setSwitchBusy(true);
    setSwitchStatus(undefined);
    try {
      const outcome = await window.ghosthands.connectSwitchWifi(switchTarget.serial);
      appendRaw(outcome.raw);
      if (outcome.ok) {
        setSwitchStatus({ ok: true, text: outcome.message ?? `Switched ${displayName(switchTarget)} to Wi-Fi.` });
        void refreshDevices();
        void refreshWifiDevices();
      } else {
        setSwitchStatus({ ok: false, text: outcome.error ?? "Could not switch the phone to Wi-Fi." });
      }
    } catch (error) {
      setSwitchStatus({ ok: false, text: errorText(error) });
    } finally {
      setSwitchBusy(false);
    }
  };

  const toggleWifi = async (address: string, enabled: boolean): Promise<void> => {
    setWifiError(undefined);
    try {
      setWifiDevices(await window.ghosthands.setWifiDeviceEnabled(address, enabled));
    } catch (error) {
      setWifiError(errorText(error));
    }
  };

  const forgetWifi = async (address: string): Promise<void> => {
    setWifiError(undefined);
    try {
      setWifiDevices(await window.ghosthands.forgetWifiDevice(address));
    } catch (error) {
      setWifiError(errorText(error));
    }
  };

  const connectFound = async (address: string): Promise<void> => {
    setFoundBusy(address);
    setFoundStatus(undefined);
    try {
      const outcome = await window.ghosthands.connectManual({ address });
      appendRaw(outcome.raw);
      if (outcome.ok) {
        setFoundStatus({ ok: true, text: outcome.message ?? `Connected to ${address}.` });
        void refreshDevices();
        void refreshWifiDevices();
      } else {
        setFoundStatus({ ok: false, text: outcome.error ?? `Could not connect to ${address}.` });
      }
    } catch (error) {
      setFoundStatus({ ok: false, text: errorText(error) });
    } finally {
      setFoundBusy(undefined);
    }
  };

  const submitManual = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const address = manualAddress.trim();
    if (address === "") {
      setManualStatus({ ok: false, text: "Enter an address such as 192.168.1.20:37055." });
      return;
    }
    setManualBusy(true);
    setManualStatus(undefined);
    try {
      const outcome = await window.ghosthands.connectManual({ address });
      appendRaw(outcome.raw);
      if (outcome.ok) {
        setManualStatus({ ok: true, text: outcome.message ?? `Connected to ${address}.` });
        void refreshDevices();
        void refreshWifiDevices();
      } else {
        setManualStatus({ ok: false, text: outcome.error ?? `Could not connect to ${address}.` });
      }
    } catch (error) {
      setManualStatus({ ok: false, text: errorText(error) });
    } finally {
      setManualBusy(false);
    }
  };

  const wizard = (
      <div
        ref={dialogRef}
        className={embedded ? "connect-wizard connect-embedded" : "connect-wizard"}
        role={embedded ? "region" : "dialog"}
        aria-modal={embedded ? undefined : true}
        aria-labelledby={embedded ? undefined : "connect-title"}
        aria-describedby="connect-desc"
        tabIndex={embedded ? undefined : -1}
      >
        {embedded ? (
          <p id="connect-desc" className="small muted">
            Add a phone with a cable, or pair one over Wi-Fi.
          </p>
        ) : (
          <header className="connect-head">
            <div>
              <h2 id="connect-title" className="heading">
                Connect a phone
              </h2>
              <p id="connect-desc" className="small muted">
                Add a phone with a cable, or pair one over Wi-Fi.
              </p>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close">
              <Icon name="x" />
            </button>
          </header>
        )}

        {readyNotice !== undefined && (
          <div className="connect-ready" role="status">
            <span className="dot ready" aria-hidden="true" />
            <div>
              <strong>{readyNotice.sentence}</strong>
              <p className="small muted">{readyNotice.detail}</p>
            </div>
          </div>
        )}

        <div className="connect-tabs" role="tablist" aria-label="Connection type">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`connect-tab-${id}`}
              className="connect-tab"
              aria-selected={tab === id}
              aria-controls={`connect-pane-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={(event) => onTabKeyDown(event, id)}
            >
              {id === "wired" ? "Wired" : "Wireless"}
            </button>
          ))}
        </div>

        <div className="connect-body">
          {tab === "wired" && (
            <section
              className="connect-pane connect-wired-grid"
              id="connect-pane-wired"
              role="tabpanel"
              aria-labelledby="connect-tab-wired"
            >
              <div className="connect-col">
                <span className="label">Step 1</span>
                <h3 className="connect-step-title">Turn on USB debugging</h3>
                <div className="connect-brand-chips" role="group" aria-label="Phone brand">
                  {BRAND_GUIDES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="connect-brand-chip"
                      aria-pressed={brand === item.id}
                      onClick={() => {
                        setBrandOverride(item.id);
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="connect-brand-row">
                  <svg className="connect-illustration" viewBox="0 0 120 156" aria-hidden="true">
                    <rect className="connect-illus-shell" x="23" y="6" width="74" height="134" rx="16" />
                    <rect className="connect-illus-screen" x="30" y="15" width="60" height="116" rx="10" />
                    <rect className="connect-illus-bar" x="38" y="29" width="44" height="12" rx="6" />
                    <text x="60" y="37.5" textAnchor="middle" className="connect-illus-text">
                      USB DEBUG
                    </text>
                    <rect className="connect-illus-line" x="38" y="52" width="44" height="9" rx="3" />
                    <rect className="connect-illus-line" x="38" y="70" width="34" height="7" rx="3" />
                    <rect className="connect-illus-toggle" x="38" y="89" width="44" height="23" rx="7" />
                    <circle className="connect-illus-knob" cx="73" cy="100.5" r="5" />
                  </svg>
                  <ol className="connect-brand-steps small">
                    {guide.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
                {usbDevices.length > 0 && (
                  <p className="small connect-detected">
                    Detected on USB:{" "}
                    {usbDevices
                      .map((device) => `${device.name ?? brandGuide(device.brand).label} (vendor ${device.vendorId})`)
                      .join(", ")}
                    .
                  </p>
                )}
              </div>

              <div className="connect-col">
                <span className="label">Step 2</span>
                <h3 className="connect-step-title">Plug in with USB</h3>
                <div className="connect-detect-card">
                  <ol className="connect-state-list" aria-label="Connection state">
                    {WIRED_STATES.map((state, index) => (
                      <li
                        key={state.id}
                        className={
                          index < currentIndex
                            ? "connect-state done"
                            : index === currentIndex
                              ? "connect-state now"
                              : "connect-state"
                        }
                        aria-current={index === currentIndex ? "step" : undefined}
                      >
                        <span className="connect-state-mark">
                          {index < currentIndex ? <CheckMark /> : index + 1}
                        </span>
                        {state.id === "none" && readyNotice !== undefined ? "No USB phone" : state.label}
                      </li>
                    ))}
                  </ol>
                  <p className="small connect-state-message" role="status">
                    {wiredMessage}
                  </p>
                  {wiredState !== "ready" && (
                    <ul className="connect-problem-list small muted">
                      <li>Look at the phone and tap Allow USB debugging.</li>
                      <li>A charge-only cable won't work. Try a cable that carries data.</li>
                      <li>Try another USB port on the PC, not a hub.</li>
                    </ul>
                  )}
                  {platform === "win32" && (brand !== "google" || wiredState !== "ready") && (
                    <p className="small connect-driver-hint">
                      Windows may need a USB driver for {guide.label}.{" "}
                      <a href={guide.driverUrl} target="_blank" rel="noreferrer">
                        {guide.driverLabel}
                      </a>
                      .
                    </p>
                  )}
                  {usbResult?.ok === false && (
                    <p className="small error-text" role="alert">
                      {usbResult.error}
                    </p>
                  )}
                  <div className="connect-actions">
                    <button type="button" className="button compact" disabled={checking} onClick={() => void checkNow()}>
                      {checking ? "Checking" : "Check status"}
                    </button>
                    <span className="small muted">Detecting over adb</span>
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === "wireless" && (
            <section
              className="connect-pane connect-wireless-grid"
              id="connect-pane-wireless"
              role="tabpanel"
              aria-labelledby="connect-tab-wireless"
            >
              <div className="connect-col">
                <span className="label">Step 1</span>
                <h3 className="connect-step-title">Scan to pair</h3>
                <p className="small muted">
                  On the phone: Settings, Developer options, Wireless debugging, Pair device with QR code.
                </p>
                <div className="connect-qr-row">
                  <div className="connect-qr-box">
                    <svg
                      className="connect-qr-svg"
                      viewBox={`0 0 ${qr.size + 8} ${qr.size + 8}`}
                      role="img"
                      aria-label="QR code for wireless debugging pairing"
                      shapeRendering="crispEdges"
                    >
                      <rect width={qr.size + 8} height={qr.size + 8} fill="#ffffff" />
                      <path d={qrPath} fill="#0f1115" />
                    </svg>
                  </div>
                  <div className="connect-qr-side">
                    <span className="chip">{credentials.name}</span>
                    <p className="small muted">
                      Shown on this computer only. The phone camera reads the pairing code.
                    </p>
                    <code className="connect-qr-payload">
                      {`WIFI:T:ADB;S:${credentials.name};P:${"•".repeat(credentials.password.length)};;`}
                    </code>
                    <button
                      type="button"
                      className="button compact"
                      onClick={newQrCode}
                      disabled={qrStatus.kind === "pairing"}
                      title={qrStatus.kind === "pairing" ? "Wait for the pairing to finish." : undefined}
                    >
                      New code
                    </button>
                  </div>
                </div>
              </div>

              <div className="connect-col">
                <span className="label">Step 2</span>
                <h3 className="connect-step-title">Watch for the phone</h3>
                <div className="connect-watch-card" role="status">
                  <div className="connect-watch-head">
                    <span className={`dot ${qrStatus.kind === "paired" ? "ready" : qrStatus.kind === "error" ? "warn" : ""}`} />
                    <div>
                      <strong>
                        {qrStatus.kind === "watching"
                          ? "Watching for pairing"
                          : qrStatus.kind === "pairing"
                            ? "Pairing"
                            : qrStatus.kind === "paired"
                              ? "Paired and connected"
                              : "Pairing problem"}
                      </strong>
                      <span className="small muted connect-watch-sub">On this network only</span>
                    </div>
                  </div>
                  <p className={qrStatus.kind === "error" ? "small error-text" : "small"}>{qrStatus.text}</p>
                  {pairingSeen !== undefined && qrStatus.kind !== "paired" && (
                    <p className="small muted">Pairing service found at {pairingSeen}.</p>
                  )}
                  {connectService !== undefined && qrStatus.kind !== "paired" && (
                    <p className="small muted">Connect service ready at {connectService.address}.</p>
                  )}
                  {mdns?.ok === true && mdnsServices.length === 0 && qrStatus.kind === "watching" && (
                    <p className="small muted">No adb mDNS services yet. Keep this tab open; pairing finishes on its own.</p>
                  )}
                </div>

                <button
                  type="button"
                  className="button compact connect-disclosure"
                  aria-expanded={pairCodeOpen}
                  aria-controls="connect-pair-code-panel"
                  onClick={() => setPairCodeOpen((open) => !open)}
                >
                  {pairCodeOpen ? "Hide pairing code" : "Use a pairing code instead"}
                </button>
                {pairCodeOpen && (
                  <form id="connect-pair-code-panel" className="connect-inline-form" onSubmit={(event) => void submitPairCode(event)}>
                    <label className="connect-field small">
                      IP address
                      <input
                        className="connect-input"
                        type="text"
                        inputMode="url"
                        value={pairHost}
                        placeholder="192.168.1.20"
                        maxLength={253}
                        onChange={(event) => setPairHost(event.target.value)}
                      />
                    </label>
                    <div className="connect-field-row">
                      <label className="connect-field small">
                        Pairing port
                        <input
                          className="connect-input"
                          type="number"
                          min={1}
                          max={65535}
                          value={pairingPort}
                          placeholder="37099"
                          onChange={(event) => setPairingPort(event.target.value)}
                        />
                      </label>
                      <label className="connect-field small">
                        Pairing code
                        <input
                          className="connect-input"
                          type="text"
                          inputMode="numeric"
                          value={pairCode}
                          placeholder="123456"
                          maxLength={6}
                          onChange={(event) => setPairCode(event.target.value)}
                        />
                      </label>
                      <label className="connect-field small">
                        Connect port
                        <input
                          className="connect-input"
                          type="number"
                          min={1}
                          max={65535}
                          value={connectPort}
                          placeholder="5555"
                          onChange={(event) => setConnectPort(event.target.value)}
                        />
                      </label>
                    </div>
                    {pairCodeStatus !== undefined && (
                      <p className={pairCodeStatus.ok ? "small connect-success" : "small error-text"} role="status">
                        {pairCodeStatus.text}
                      </p>
                    )}
                    <div className="connect-actions">
                      <button type="submit" className="button compact primary" disabled={pairCodeBusy}>
                        {pairCodeBusy ? "Pairing" : "Pair and connect"}
                      </button>
                    </div>
                  </form>
                )}

                <div className="connect-switch-card">
                  <div>
                    <strong>Already plugged in?</strong>
                    <p className="small muted">Use the USB connection you already allowed to switch this phone to Wi-Fi.</p>
                  </div>
                  {readyUsbDevices.length > 1 && (
                    <label className="connect-field small">
                      Phone
                      <select
                        className="connect-input"
                        value={switchTarget?.serial ?? ""}
                        onChange={(event) => setSwitchSerial(event.target.value)}
                      >
                        {readyUsbDevices.map((device) => (
                          <option key={device.serial} value={device.serial}>
                            {displayName(device)} ({device.serial})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    className="button compact primary connect-block"
                    disabled={switchTarget === undefined || switchBusy}
                    title={
                      switchTarget === undefined
                        ? "Plug in a phone with USB debugging allowed first."
                        : switchBusy
                          ? "Switching the phone to Wi-Fi."
                          : undefined
                    }
                    onClick={() => void switchWifi()}
                  >
                    {switchBusy
                      ? "Switching"
                      : switchTarget === undefined
                        ? "Switch to Wi-Fi"
                        : `Switch ${displayName(switchTarget)} to Wi-Fi`}
                  </button>
                  {switchTarget === undefined && (
                    <p className="small muted">
                      Plug in a phone with USB debugging allowed first. On Android 11 and later you can also turn on
                      Wireless debugging and scan the QR code.
                    </p>
                  )}
                  {switchStatus !== undefined && (
                    <p className={switchStatus.ok ? "small connect-success" : "small error-text"} role="status">
                      {switchStatus.text}
                    </p>
                  )}
                </div>

                <div className="connect-remembered">
                  <div className="section-head">
                    <span className="label">Remembered Wi-Fi devices</span>
                    <span className="small muted">{wifiDevices.length}</span>
                  </div>
                  {wifiError !== undefined && (
                    <p className="small error-text" role="alert">
                      {wifiError}
                    </p>
                  )}
                  {wifiDevices.length === 0 ? (
                    <p className="small muted">No remembered Wi-Fi devices yet. Paired phones appear here and reconnect on their own.</p>
                  ) : (
                    <ul className="connect-wifi-list">
                      {wifiDevices.map((wifi) => {
                        const seen =
                          wifi.serial === undefined ? undefined : findWifiServiceForSerial(mdnsServices, wifi.serial);
                        const elsewhere = seen !== undefined && seen.address !== wifi.address ? seen.address : undefined;
                        return (
                          <li key={wifi.address} className="connect-wifi-row">
                            <label className="small connect-wifi-toggle">
                              <input
                                type="checkbox"
                                checked={wifi.enabled}
                                onChange={(event) => void toggleWifi(wifi.address, event.target.checked)}
                              />
                              Reconnect
                            </label>
                            <span className="code">{wifi.address}</span>
                            {elsewhere !== undefined && (
                              <span className="small muted connect-wifi-found">
                                Found at <span className="code">{elsewhere}</span>{" "}
                                <button
                                  type="button"
                                  className="link-button"
                                  disabled={foundBusy === elsewhere}
                                  onClick={() => void connectFound(elsewhere)}
                                >
                                  {foundBusy === elsewhere ? "Connecting" : "Connect"}
                                </button>
                              </span>
                            )}
                            <button
                              type="button"
                              className="link-button danger"
                              onClick={() => void forgetWifi(wifi.address)}
                              aria-label={`Forget ${wifi.address}`}
                            >
                              Forget
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {foundStatus !== undefined && (
                    <p className={foundStatus.ok ? "small connect-success" : "small error-text"} role="status">
                      {foundStatus.text}
                    </p>
                  )}
                  <p className="small muted">
                    Wireless debugging turns off when the phone restarts. Turn it back on and Ghosthands reconnects by
                    itself, with no new address to type.
                  </p>
                </div>

                <details className="connect-advanced">
                  <summary>Advanced options</summary>
                  <div className="connect-advanced-body">
                    <p className="small muted">adb path, manual ip:port and raw adb output. Leave these alone unless detection fails.</p>
                    <dl className="connect-facts small">
                      <dt>adb path</dt>
                      <dd className="code">{adbInfo?.adbPath ?? "Checking..."}</dd>
                      <dt>Platform</dt>
                      <dd className="code">{platformLabel(platform)}</dd>
                      {adbInfo?.version !== undefined && (
                        <>
                          <dt>Version</dt>
                          <dd className="code connect-version">{adbInfo.version}</dd>
                        </>
                      )}
                    </dl>
                    {adbInfo?.error !== undefined && (
                      <p className="small error-text" role="alert">
                        {adbInfo.error}
                      </p>
                    )}
                    {onOpenAdbSettings !== undefined && (
                      <p className="small muted">
                        adb download, video defaults and audio settings live in Settings under Phone, video and audio.{" "}
                        <button type="button" className="link-button" onClick={onOpenAdbSettings}>
                          Open phone, video and audio settings
                        </button>
                      </p>
                    )}
                    <form className="connect-inline-form" onSubmit={(event) => void submitManual(event)}>
                      <label className="connect-field small">
                        Manual ip:port
                        <input
                          className="connect-input"
                          type="text"
                          value={manualAddress}
                          placeholder="192.168.1.20:37055"
                          maxLength={300}
                          onChange={(event) => setManualAddress(event.target.value)}
                        />
                      </label>
                      {manualStatus !== undefined && (
                        <p className={manualStatus.ok ? "small connect-success" : "small error-text"} role="status">
                          {manualStatus.text}
                        </p>
                      )}
                      <div className="connect-actions">
                        <button type="submit" className="button compact" disabled={manualBusy}>
                          {manualBusy ? "Connecting" : "Connect"}
                        </button>
                      </div>
                    </form>
                    <div className="connect-raw-wrap">
                      <span className="label">Raw adb output</span>
                      <pre className="snippet connect-raw">{rawOutput === "" ? "No adb output yet." : rawOutput}</pre>
                    </div>
                  </div>
                </details>
              </div>
            </section>
          )}
        </div>

        <footer className="connect-foot">
          <span className="small muted">Both tabs use adb on this computer. Nothing connects without your click.</span>
          {onOpenRescue !== undefined && (
            <button type="button" className="btn sm" data-usage="rescue-open" onClick={onOpenRescue}>
              Broken screen or touch
            </button>
          )}
        </footer>
      </div>
  );

  if (embedded) return wizard;
  return (
    <div
      className="connect-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {wizard}
    </div>
  );
}
