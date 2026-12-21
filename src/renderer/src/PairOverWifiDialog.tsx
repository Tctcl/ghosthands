import { useState, type FormEvent } from "react";

/** Pairs with a phone over Wi-Fi using Android's Wireless debugging pairing flow. */
export function PairOverWifiDialog({ onClose }: { onClose: () => void }) {
  const [host, setHost] = useState("");
  const [pairingPort, setPairingPort] = useState("");
  const [code, setCode] = useState("");
  const [connectPort, setConnectPort] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ readonly ok: boolean; readonly text: string }>();

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsedPairingPort = Number(pairingPort);
    const parsedConnectPort = Number(connectPort);
    if (host.trim() === "") {
      setStatus({ ok: false, text: "Enter the phone's IP address." });
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setStatus({ ok: false, text: "Enter the 6-digit pairing code from Wireless debugging." });
      return;
    }
    if (!Number.isInteger(parsedPairingPort) || parsedPairingPort < 1 || parsedPairingPort > 65535) {
      setStatus({ ok: false, text: "Enter the pairing port, a number from 1 to 65535." });
      return;
    }
    if (!Number.isInteger(parsedConnectPort) || parsedConnectPort < 1 || parsedConnectPort > 65535) {
      setStatus({ ok: false, text: "Enter the connect port, a number from 1 to 65535." });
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
      setStatus({
        ok: result.ok,
        text: result.ok
          ? `${result.message} Ghosthands remembers this Wi-Fi device and reconnects it when it drops.`
          : result.error,
      });
    } catch (error) {
      setStatus({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="pair-wifi-title">
        <h2 id="pair-wifi-title" className="heading">
          Pair over Wi-Fi
        </h2>
        <p className="body">
          On the phone, open Settings, Developer options, then Wireless debugging. Pair with code shows a pairing port and
          a 6-digit code. The main Wireless debugging screen shows the IP address and connect port.
        </p>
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
            <button type="button" className="button" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Pairing" : "Pair and connect"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
