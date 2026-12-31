import { useEffect, useRef, useState } from "react";

type SwitchFrame =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly url: string }
  | { readonly state: "error"; readonly message: string };

/**
 * A Switch console's screen as a panel. The hub has no live SysDVR stream to the window
 * yet, so this shows the existing sys-botbase screenshot, refreshed in place.
 */
export function SwitchView({ ip, name }: { readonly ip: string; readonly name: string }) {
  const [frame, setFrame] = useState<SwitchFrame>({ state: "loading" });
  const retryRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let currentUrl: string | undefined;
    let polling = false;

    const release = (): void => {
      if (currentUrl !== undefined) {
        URL.revokeObjectURL(currentUrl);
        currentUrl = undefined;
      }
    };

    const poll = async (): Promise<void> => {
      if (cancelled || polling) return;
      polling = true;
      try {
        const result = await window.ghosthands.switchScreenshot(ip);
        if (cancelled) return;
        if (result.ok) {
          const buffer = new ArrayBuffer(result.jpeg.byteLength);
          new Uint8Array(buffer).set(result.jpeg);
          const url = URL.createObjectURL(new Blob([buffer], { type: "image/jpeg" }));
          release();
          currentUrl = url;
          setFrame({ state: "ready", url });
        } else {
          release();
          setFrame({ state: "error", message: result.error });
        }
      } catch (error) {
        if (!cancelled) {
          release();
          setFrame({ state: "error", message: error instanceof Error ? error.message : String(error) });
        }
      } finally {
        polling = false;
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 2_000);
    };

    retryRef.current = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      void poll();
    };
    void poll();
    return () => {
      cancelled = true;
      retryRef.current = () => undefined;
      if (timer !== undefined) clearTimeout(timer);
      release();
    };
  }, [ip]);

  return (
    <div className="switch-view">
      {frame.state === "ready" && (
        <img className="switch-screen" src={frame.url} alt={`Screen of ${name}`} draggable={false} />
      )}
      {frame.state === "loading" && <p className="small muted switch-message">Connecting to {name}.</p>}
      {frame.state === "error" && (
        <div className="switch-message" role="status">
          <p className="small error-text">{frame.message}</p>
          <button type="button" className="btn sm" onClick={() => retryRef.current()}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
