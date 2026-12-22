import { useState } from "react";
import { brandGuide } from "../../../shared/connect.js";
import { PairingCodeForm } from "../connect/PairingCodeForm";
import { Icon } from "../Icons";
import { useDevices } from "../useDevices";
import { detectPhone, type PhoneMode } from "./setupDetection";
import { WarningIcon } from "./SetupIcons";

const USB_STEPS = brandGuide("google").steps;

function PhoneMock({ mode }: { readonly mode: PhoneMode }) {
  return (
    <div className="setup-phone-mock-card">
      <div className="setup-phone-mock" aria-hidden="true">
        <div className="setup-phone-screen">
          <div className="setup-phone-dialog">
            <WarningIcon size={14} />
            <strong>Allow USB debugging?</strong>
            <span>The computer's RSA key fingerprint is:</span>
            <code>3A:7F:1C:98:22:E4</code>
            <span>Always allow from this computer</span>
            <div className="setup-phone-buttons">
              <span>Cancel</span>
              <span className="allow">Allow</span>
            </div>
          </div>
        </div>
      </div>
      <p className="setup-phone-caption">
        {mode === "usb"
          ? "When this dialog appears on the phone, tap Allow."
          : "Enter the code shown on the phone, then pair with this computer."}
      </p>
    </div>
  );
}

export function PhoneStep() {
  const result = useDevices();
  const [mode, setMode] = useState<PhoneMode>("usb");
  const devices = result?.ok === true ? result.devices : [];
  const phone = detectPhone(devices, mode);

  return (
    <div className="setup-phone-layout">
      <section className="setup-card setup-phone-left" aria-label="Phone connection steps">
        <div className="setup-card-head setup-phone-head">
          <span className="setup-card-icon ok">
            <Icon name="phone" size="sm" />
          </span>
          <h2 className="setup-card-title">Enable USB debugging</h2>
        </div>
        <div className="segmented setup-phone-toggle" role="group" aria-label="Connection type">
          <button type="button" aria-pressed={mode === "usb"} onClick={() => setMode("usb")}>
            <Icon name="usb" size="xs" />
            USB cable
          </button>
          <button type="button" aria-pressed={mode === "wifi"} onClick={() => setMode("wifi")}>
            <Icon name="wifi" size="xs" />
            Wi-Fi (Android 11 and later)
          </button>
        </div>

        {mode === "usb" ? (
          <ol className="setup-numbered-steps">
            {USB_STEPS.map((step, index) => (
              <li key={step}>
                <span className="setup-step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="setup-wifi-path">
            <span className="setup-field-label">On Wi-Fi (Android 11 and later)</span>
            <p className="setup-card-text">Developer options &gt; Wireless debugging &gt; Pair device with pairing code.</p>
            <PairingCodeForm compact />
          </div>
        )}
      </section>

      <div className="setup-phone-right">
        <PhoneMock mode={mode} />
        <div className="setup-status-grid">
          <article className="setup-status-card" data-active={phone.status !== "connected" ? "true" : "false"}>
            <span className="setup-status-label">While waiting</span>
            <div className="setup-status-title">
              <span className={`dot ${phone.status === "connected" ? "ready" : "live"}`} />
              {phone.status === "connected" ? "Phone connected" : phone.title}
            </div>
            <p className="small muted">{phone.status === "connected" ? "The phone allowed this computer." : phone.detail}</p>
            <p className="small muted">{phone.note}</p>
          </article>
          <article className="setup-status-card" data-active={phone.status === "connected" ? "true" : "false"}>
            <span className="setup-status-label">Once connected</span>
            <div className="setup-status-title">
              {phone.status === "connected" && <Icon name="check" size="sm" />}
              {phone.status === "connected" ? "Connected" : "No phone connected yet"}
            </div>
            <p className="small muted">
              {phone.status === "connected" ? phone.detail : "Connect the phone to see it here."}
            </p>
            <p className="small muted">
              {phone.status === "connected" ? phone.note : "The screen is ready to add as a panel."}
            </p>
          </article>
        </div>
      </div>
    </div>
  );
}
