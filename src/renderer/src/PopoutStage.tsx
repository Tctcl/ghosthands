import { useEffect, useState } from "react";
import { displayName, type Device } from "../../shared/devices.js";
import { Icon } from "./Icons";
import { ScreenView } from "./ScreenView";

/** The small pop-out window: one device screen, readable on its own, with agent cursors. */
export function PopoutStage({ serial, display }: { serial: string; display: string }) {
  const [device, setDevice] = useState<Device>();
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [error, setError] = useState<string>();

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

  const toggleAlwaysOnTop = (): void => {
    const next = !alwaysOnTop;
    setError(undefined);
    void window.ghosthands
      .setPopoutAlwaysOnTop({ serial, display, alwaysOnTop: next })
      .then(
        (result) => {
          if (result.ok) setAlwaysOnTop(next);
          else setError(result.error);
        },
        (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)),
      );
  };

  const name = device === undefined ? serial : displayName(device);

  return (
    <div className="popout-shell">
      <header className="popout-head">
        <div className="popout-title">
          <Icon name="phone" size="sm" />
          <span>{name}</span>
          {display !== "main" && <span className="chip">{display}</span>}
        </div>
        <div className="popout-actions">
          <button
            type="button"
            className={alwaysOnTop ? "icon-btn sm active" : "icon-btn sm"}
            aria-label="Keep pop-out window on top"
            aria-pressed={alwaysOnTop}
            title={alwaysOnTop ? "Stop keeping this window on top" : "Keep this window on top"}
            onClick={toggleAlwaysOnTop}
          >
            <Icon name="pin" size="sm" />
          </button>
          <button type="button" className="icon-btn sm" aria-label="Close pop-out window" onClick={() => window.close()}>
            <Icon name="x" size="sm" />
          </button>
        </div>
      </header>
      {error !== undefined && (
        <p className="small error-text popout-error" role="alert">
          {error}
        </p>
      )}
      <main className="popout-stage" aria-label={`Screen of ${name}`}>
        <ScreenView serial={serial} display={display} name={name} keepSessionOnUnmount />
      </main>
    </div>
  );
}
