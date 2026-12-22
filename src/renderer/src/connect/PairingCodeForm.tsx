import { useState, type FormEvent } from "react";
import type { RescueActionResult } from "../../../shared/rescue.js";
import { pairFormError, parseIpPort } from "./pairing";

export interface PairingCodeFormProps {
  /** Two compact fields for the setup flow: pairing code and IP:port. */
  readonly compact?: boolean;
  readonly onPaired?: (message: string) => void;
  readonly onClose?: () => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Finds the connect port advertised over mDNS for the same phone, if it is visible. */
async function findConnectPort(host: string): Promise<number | undefined> {
  try {
    const result = await window.ghosthands.connectMdnsServices();
    if (!result.ok) return undefined;
    const service = result.services.find(
      (entry) => entry.type === "_adb-tls-connect._tcp" && entry.host === host,
    );
    return service?.port;
  } catch {
    return undefined;
  }
}

/**
 * Pairs with an Android phone over Wi-Fi using the existing adb pair and connect IPC.
 * In compact mode it asks for the pairing code and the phone's IP:port, and looks up the
 * connect port over mDNS; the rescue dialog keeps all four fields.
 */
export function PairingCodeForm({ compact = false, onPaired, onClose }: PairingCodeFormProps) {
  const [address, setAddress] = useState("");
  const [host, setHost] = useState("");
  const [pairingPort, setPairingPort] = useState("");
  const [connectPort, setConnectPort] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const finish = (result: RescueActionResult): void => {
    if (result.ok) {
      setStatus({
        ok: true,
        text: `${result.message} Ghosthands remembers this Wi-Fi device and reconnects it when it drops.`,
      });
      onPaired?.(result.message);
    } else {
      setStatus({ ok: false, text: result.error });
    }
  };

  const submitCompact = async (): Promise<void> => {
    const parsed = parseIpPort(address);
    if (!parsed.ok) {
      setStatus({ ok: false, text: parsed.error });
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setStatus({ ok: false, text: "Enter the 6-digit pairing code from Wireless debugging." });
      return;
    }
    setBusy(true);
    setStatus(undefined);
    try {
      const discovered = await findConnectPort(parsed.value.host);
      const connect = discovered ?? 5555;
      let result = await window.ghosthands.pairWifi({
        host: parsed.value.host,
        pairingPort: parsed.value.port,
        code: code.trim(),
        connectPort: connect,
      });
      if (!result.ok && result.error.startsWith("Paired, but connecting failed")) {
        await wait(700);
        const retryPort = await findConnectPort(parsed.value.host);
        if (retryPort !== undefined && retryPort !== connect) {
          try {
            const retry = await window.ghosthands.connectManual({
              address: `${parsed.value.host}:${retryPort}`,
            });
            if (retry.ok) {
              result = {
                ok: true,
                message: retry.message ?? `Connected to ${parsed.value.host}:${retryPort}.`,
                ...(retry.serial === undefined ? {} : { serial: retry.serial }),
              };
            }
          } catch {
            // Keep the original pairing error below.
          }
        }
      }
      finish(result);
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const submitFull = async (): Promise<void> => {
    const parsedPairingPort = Number(pairingPort);
    const parsedConnectPort = Number(connectPort);
    const problem = pairFormError({
      host: host.trim(),
      pairingPort: parsedPairingPort,
      code: code.trim(),
      connectPort: parsedConnectPort,
    });
    if (problem !== undefined) {
      setStatus({ ok: false, text: problem });
      return;
    }
    setBusy(true);
    setStatus(undefined);
    try {
      const result = await window.ghosthands.pairWifi({
        host: host.trim(),
        pairingPort: parsedPairingPort,
        code: code.trim(),
        connectPort: parsedConnectPort,
      });
      finish(result);
    } catch (error) {
      setStatus({ ok: false, text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (compact) await submitCompact();
    else await submitFull();
  };

  if (compact) {
    return (
      <form className="setup-pair-form" onSubmit={(event) => void submit(event)}>
        <div className="setup-pair-fields">
          <label className="setup-field">
            <span className="setup-field-label">Pairing code</span>
            <input
              className="setup-input mono"
              type="text"
              inputMode="numeric"
              value={code}
              placeholder="Enter 6 digits"
              maxLength={6}
              autoComplete="off"
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <label className="setup-field setup-field-grow">
            <span className="setup-field-label">Phone IP:port</span>
            <input
              className="setup-input mono"
              type="text"
              inputMode="url"
              value={address}
              placeholder="192.168.1.42:37001"
              maxLength={260}
              autoComplete="off"
              onChange={(event) => setAddress(event.target.value)}
            />
          </label>
        </div>
        {status !== undefined && (
          <p className={status.ok ? "setup-pair-status ok" : "setup-pair-status error"} role="status">
            {status.text}
          </p>
        )}
        <div className="setup-actions-row">
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Pairing" : "Pair and connect"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form className="rescue-form" onSubmit={(event) => void submit(event)}>
      <label className="small rescue-field">
        IP address
        <input
          className="rescue-input"
          type="text"
          inputMode="url"
          value={host}
          placeholder="192.168.1.20"
          maxLength={253}
          onChange={(event) => setHost(event.target.value)}
        />
      </label>
      <div className="rescue-field-row">
        <label className="small rescue-field">
          Pairing port
          <input
            className="rescue-input"
            type="number"
            min={1}
            max={65535}
            value={pairingPort}
            placeholder="37099"
            onChange={(event) => setPairingPort(event.target.value)}
          />
        </label>
        <label className="small rescue-field">
          Pairing code
          <input
            className="rescue-input"
            type="text"
            inputMode="numeric"
            value={code}
            placeholder="123456"
            maxLength={6}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
      </div>
      <label className="small rescue-field">
        Connect port
        <input
          className="rescue-input"
          type="number"
          min={1}
          max={65535}
          value={connectPort}
          placeholder="5555"
          onChange={(event) => setConnectPort(event.target.value)}
        />
      </label>
      {status !== undefined && (
        <p className={status.ok ? "small rescue-status" : "small error-text"} role="status">
          {status.text}
        </p>
      )}
      <div className="dialog-actions">
        {onClose !== undefined && (
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
        )}
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Pairing" : "Pair and connect"}
        </button>
      </div>
    </form>
  );
}
