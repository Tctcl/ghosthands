import { useEffect, useState } from "react";
import { displayName, type Device } from "../../shared/devices.js";
import { Icon } from "./Icons";
import { ScreenView } from "./ScreenView";

/** The small pop-out window: one device screen, readable on its own, with agent cursors. */
export function PopoutStage({ serial, display }: { serial: string; display: string }) {
  const [device, setDevice] = useState<Device>();

  useEffect(() => {
    let cancelled = false;
    void window.ghosthands.listDevices().then(
      (result) => {
        if (cancelled || !result.ok) return;
        setDevice(result.devices.find((item) => item.serial === serial));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [serial]);

  const name = device === undefined ? serial : displayName(device);

  return (
    <div className="popout-shell">
      <header className="popout-head">
        <div className="popout-title">
          <Icon name="phone" size="sm" />
          <span>{name}</span>
          {display !== "main" && <span className="chip">{display}</span>}
        </div>
        <button type="button" className="icon-btn sm" aria-label="Close pop-out window" onClick={() => window.close()}>
          <Icon name="x" size="sm" />
        </button>
      </header>
      <main className="popout-stage" aria-label={`Screen of ${name}`}>
        <ScreenView serial={serial} display={display} name={name} keepSessionOnUnmount />
      </main>
    </div>
  );
}
