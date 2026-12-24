import { useEffect, useState } from "react";
import { displayName, type Device } from "../../shared/devices.js";
import { MAIN_DISPLAY } from "../../shared/screen.js";
import { Icon } from "./Icons";
import { ScreenView } from "./ScreenView";
import { useGames } from "./useGames";
import { usePictureTurn } from "./usePictureTurn";

/** The small pop-out window: one device screen, readable on its own, with agent cursors. */
export function PopoutStage({ serial, display }: { serial: string; display: string }) {
  const [device, setDevice] = useState<Device>();
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [error, setError] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [turn] = usePictureTurn(serial, display);
  const canPlay = display === MAIN_DISPLAY;
  const games = useGames(serial, playing && canPlay, (orientation) => {
    void window.ghosthands.setOrientation({ serial, orientation }).catch(() => undefined);
  });
  const profile = playing && canPlay ? games.active : undefined;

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
          {canPlay && (
            <button
              type="button"
              className={playing ? "icon-btn sm active" : "icon-btn sm"}
              aria-label="Game controls"
              aria-pressed={playing}
              title={playing ? "Stop playing with keys and gamepad" : "Play with this app's game profile"}
              onClick={() => {
                // Profiles may have been added in the main window since.
                if (!playing) games.refresh();
                setPlaying(!playing);
              }}
            >
              <Icon name="gamepad" size="sm" />
            </button>
          )}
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
      {playing && profile === undefined && games.foregroundPackage !== undefined && (
        <p className="small muted popout-error" role="status">
          No game profile for the app on this phone. Create one in the main window under Game controls.
        </p>
      )}
      <main className="popout-stage" aria-label={`Screen of ${name}`}>
        <ScreenView
          serial={serial}
          display={display}
          name={name}
          turn={turn}
          keepSessionOnUnmount
          {...(profile === undefined
            ? {}
            : {
                game: {
                  profile,
                  editing: false,
                  onSelectControl: games.selectControl,
                  onUpdateControl: games.updateControl,
                },
              })}
        />
      </main>
    </div>
  );
}
