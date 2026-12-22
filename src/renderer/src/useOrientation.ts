import { useCallback, useEffect, useState } from "react";
import { DEFAULT_DEVICE_ORIENTATION, type DeviceOrientation } from "../../shared/orientation.js";

export interface OrientationView {
  readonly orientation: DeviceOrientation;
  readonly error: string | undefined;
  readonly pending: boolean;
  readonly setOrientation: (orientation: DeviceOrientation) => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The selected device's orientation and the action that changes it through adb. */
export function useOrientation(serial: string | undefined): OrientationView {
  const [state, setState] = useState<{ readonly serial: string | undefined; readonly orientation: DeviceOrientation }>({
    serial: undefined,
    orientation: DEFAULT_DEVICE_ORIENTATION,
  });
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const orientation =
    serial !== undefined && state.serial === serial ? state.orientation : DEFAULT_DEVICE_ORIENTATION;

  useEffect(() => {
    if (serial === undefined) return;
    let cancelled = false;
    void window.ghosthands.orientationState(serial).then(
      (next) => {
        if (!cancelled) setState({ serial, orientation: next });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [serial]);

  const setOrientation = useCallback(
    async (next: DeviceOrientation): Promise<void> => {
      if (serial === undefined) return;
      setPending(true);
      setError(undefined);
      try {
        const result = await window.ghosthands.setOrientation({ serial, orientation: next });
        if (result.ok) setState({ serial, orientation: result.orientation });
        else setError(result.error);
      } catch (cause) {
        setError(errorText(cause));
      } finally {
        setPending(false);
      }
    },
    [serial],
  );

  return { orientation, error, pending, setOrientation };
}
