import { useEffect, useRef, useState } from "react";
import { AndroidKey, MAIN_DISPLAY, type BroadcastInput, type QuarterTurn } from "../../../../shared/screen.js";
import { useFloating } from "../../floating";
import { Icon } from "../../Icons";
import { OrientationMenu } from "../../OrientationMenu";
import { useOrientation } from "../../useOrientation";
import { SpeakerIcon } from "../../canvas/CanvasIcons";

const KEY_POWER = 26;
const KEY_VOLUME_UP = 24;
const KEY_VOLUME_DOWN = 25;
const KEY_VOLUME_MUTE = 164;

/** Bottom bar for a phone screen: Back, Home, Recents, Power, Rotate and Volume. */
export function CanvasNavBar({
  serial,
  display,
  onUserInput,
  onBroadcast,
  turn,
  onTurn,
}: {
  readonly serial: string;
  readonly display: string;
  readonly onUserInput?: (() => void) | undefined;
  /** Set while the user's input goes to several screens. */
  readonly onBroadcast?: ((input: BroadcastInput) => void) | undefined;
  /** How far the picture is turned in the window. */
  readonly turn: QuarterTurn;
  readonly onTurn: (turn: QuarterTurn) => void;
}) {
  const orientation = useOrientation(serial);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const volumeRef = useRef<HTMLDivElement>(null);
  const volumeMenuRef = useRef<HTMLDivElement>(null);
  useFloating(volumeOpen, volumeRef, volumeMenuRef, "top");

  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (volumeRef.current?.contains(event.target as Node) !== true) setVolumeOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setVolumeOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [volumeOpen]);

  const press = (keycode: number): void => {
    onUserInput?.();
    if (onBroadcast !== undefined) {
      onBroadcast({ kind: "key", keycode, ctrl: false });
      return;
    }
    window.ghosthands.sendInput(serial, { kind: "key", keycode, ctrl: false }, display);
  };

  const volume = (keycode: number): void => {
    press(keycode);
    setVolumeOpen(false);
  };

  return (
    <div className="canvas-nav" role="toolbar" aria-label="Phone controls" data-no-drag="true">
      <button type="button" className="canvas-nav-btn" title="Back" aria-label="Back" onClick={() => press(AndroidKey.back)}>
        <Icon name="back" size="sm" />
      </button>
      <button type="button" className="canvas-nav-btn" title="Home" aria-label="Home" onClick={() => press(AndroidKey.home)}>
        <Icon name="home" size="sm" />
      </button>
      <button type="button" className="canvas-nav-btn" title="Recents" aria-label="Recents" onClick={() => press(AndroidKey.appSwitch)}>
        <Icon name="recents" size="sm" />
      </button>
      <button type="button" className="canvas-nav-btn" title="Power" aria-label="Power" onClick={() => press(KEY_POWER)}>
        <Icon name="wake" size="sm" />
      </button>
      <OrientationMenu
        turn={turn}
        onTurn={onTurn}
        {...(display === MAIN_DISPLAY
          ? {
              phone: {
                orientation: orientation.orientation,
                pending: orientation.pending,
                onSelect: (next) => void orientation.setOrientation(next),
              },
            }
          : {})}
      />
      <div className="canvas-volume-wrap" ref={volumeRef}>
        <button
          type="button"
          className="canvas-nav-btn"
          title="Volume"
          aria-label="Volume"
          aria-haspopup="menu"
          aria-expanded={volumeOpen}
          onClick={() => setVolumeOpen((open) => !open)}
        >
          <SpeakerIcon size={15} />
        </button>
        {volumeOpen && (
          <div ref={volumeMenuRef} popover="manual" className="canvas-volume-menu" role="menu" aria-label="Volume">
            <button type="button" role="menuitem" onClick={() => volume(KEY_VOLUME_UP)}>
              Volume up
            </button>
            <button type="button" role="menuitem" onClick={() => volume(KEY_VOLUME_DOWN)}>
              Volume down
            </button>
            <button type="button" role="menuitem" onClick={() => volume(KEY_VOLUME_MUTE)}>
              Mute phone
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
