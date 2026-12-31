import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CameraFacing } from "../../../shared/camera.js";
import type { Lens, Measured, ProChange, ProSettings } from "../../../shared/pro-camera.js";
import { loadCameraPrefs, saveCameraPrefs } from "../cameraPrefs";
import { browserStorage } from "../canvas/useCanvasRoom";
import type { CameraView } from "../useCamera";
import {
  loadLenses,
  openCameraFolder,
  sendCameraChange,
  startCameraRecording,
  stopCameraRecording,
  takeCameraPhoto,
} from "./bridge";
import { createChangeQueue, type ChangeQueue } from "./changes";
import {
  DEFAULT_PHOTO_OPTIONS,
  PREVIEW_VISIBLE_MS,
  effectivePhotoFormat,
  photoRequestFor,
  startCountdown,
  type PhotoOptions,
} from "./photo";
import {
  loadPresets,
  removePreset,
  savePresets,
  upsertPreset,
  type CameraPreset,
} from "./presets";
import { currentLens, visibleLenses } from "./scales";

export interface PhotoPreview {
  readonly files: readonly string[];
  /** Missing when only a RAW file was saved. */
  readonly preview: string | undefined;
  readonly key: number;
}

export interface ProCameraController {
  readonly active: boolean;
  readonly serial: string | undefined;
  readonly lenses: readonly Lens[];
  readonly sideLenses: readonly Lens[];
  readonly lens: Lens | undefined;
  readonly settings: ProSettings | undefined;
  readonly measured: Measured | undefined;
  readonly photoOptions: PhotoOptions;
  readonly changeError: string | undefined;
  readonly photoError: string | undefined;
  readonly recordError: string | undefined;
  readonly preview: PhotoPreview | undefined;
  readonly photoBusy: boolean;
  readonly countdown: number | undefined;
  readonly recording: boolean;
  readonly recordBusy: boolean;
  readonly recordingElapsedMs: number;
  readonly showGrid: boolean;
  readonly showHistogram: boolean;
  readonly presets: readonly CameraPreset[];
  readonly change: (change: ProChange) => void;
  readonly takePhoto: () => void;
  readonly cancelCountdown: () => void;
  readonly openFolder: () => void;
  readonly toggleRecording: () => void;
  readonly setPhotoOption: (patch: Partial<PhotoOptions>) => void;
  readonly setShowGrid: (shown: boolean) => void;
  readonly setShowHistogram: (shown: boolean) => void;
  readonly savePreset: (name: string) => void;
  readonly deletePreset: (name: string) => void;
}



/** All state and bridge calls of the controls that need the pro camera program. */
export function useProCamera(camera: CameraView, serial: string | undefined, facing: CameraFacing): ProCameraController {
  const pro = camera.state?.pro === false ? undefined : camera.state?.pro;
  const recordingStart = camera.state?.recording?.since;
  const hasPro = pro !== undefined;
  const proSettings = pro?.settings;
  const [answered, setAnswered] = useState<{
    readonly serial: string | undefined;
    readonly base: ProSettings | undefined;
    readonly value: ProSettings;
  }>();
  const settings =
    answered !== undefined && answered.serial === serial && answered.base === proSettings
      ? answered.value
      : proSettings;
  const proSettingsRef = useRef<ProSettings | undefined>(undefined);
  const [listedLenses, setListedLenses] = useState<{ readonly serial: string; readonly lenses: readonly Lens[] }>();
  const [changeError, setChangeError] = useState<string>();
  const [photoError, setPhotoError] = useState<string>();
  const [recordError, setRecordError] = useState<string>();
  const stateRecordError = camera.state?.recordError;
  const [photoOptionsState, setPhotoOptionsState] = useState<PhotoOptions>(DEFAULT_PHOTO_OPTIONS);
  const [preview, setPreview] = useState<PhotoPreview>();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [countdown, setCountdown] = useState<number>();
  const [recordBusy, setRecordBusy] = useState(false);
  const [recordNow, setRecordNow] = useState(() => Date.now());
  const [showGrid, setShowGrid] = useState(false);
  const [showHistogram, setShowHistogram] = useState(false);
  const [presets, setPresets] = useState<readonly CameraPreset[]>(() => loadPresets(browserStorage()));

  const queueRef = useRef<ChangeQueue | undefined>(undefined);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelCountdownRef = useRef<(() => void) | undefined>(undefined);
  const previewKey = useRef(0);

  useEffect(() => {
    proSettingsRef.current = proSettings;
  }, [proSettings]);

  useEffect(() => {
    if (!hasPro || serial === undefined) return;
    let cancelled = false;
    void loadLenses(window.ghosthands, serial).then((lenses) => {
      if (cancelled || lenses === undefined) return;
      setListedLenses({ serial, lenses });
    });
    return () => {
      cancelled = true;
    };
  }, [hasPro, serial]);

  useEffect(() => {
    if (serial === undefined) return;
    const queue = createChangeQueue(async (change) => {
      const base = proSettingsRef.current;
      const result = await sendCameraChange(window.ghosthands, serial, change);
      if (result.ok) {
        setAnswered({ serial, base, value: result.settings });
        setChangeError(undefined);
        if (change.width !== undefined || change.height !== undefined || change.fps !== undefined) {
          const prefs = loadCameraPrefs(browserStorage());
          if (
            prefs.width !== result.settings.width ||
            prefs.height !== result.settings.height ||
            prefs.fps !== result.settings.fps
          ) {
            saveCameraPrefs(browserStorage(), {
              ...prefs,
              width: result.settings.width,
              height: result.settings.height,
              fps: result.settings.fps,
            });
          }
        }
      } else {
        setChangeError(result.error);
      }
    });
    queueRef.current = queue;
    return () => {
      queue.dispose();
      if (queueRef.current === queue) queueRef.current = undefined;
    };
  }, [serial]);

  useEffect(
    () => () => {
      cancelCountdownRef.current?.();
      if (previewTimerRef.current !== undefined) clearTimeout(previewTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (recordingStart === undefined) return;
    const timer = setInterval(() => setRecordNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [recordingStart]);

  const lenses = useMemo(() => {
    if (listedLenses !== undefined && listedLenses.serial === serial && listedLenses.lenses.length > 0) {
      return listedLenses.lenses;
    }
    return pro?.lenses ?? [];
  }, [listedLenses, pro?.lenses, serial]);
  const sideLenses = useMemo(() => visibleLenses(lenses, facing), [lenses, facing]);
  const lens = useMemo(
    () => (settings === undefined ? undefined : currentLens(lenses, settings, facing)),
    [lenses, settings, facing],
  );
  const photoOptions = useMemo<PhotoOptions>(
    () => ({ ...photoOptionsState, format: effectivePhotoFormat(photoOptionsState.format, lens) }),
    [photoOptionsState, lens],
  );

  const change = useCallback((next: ProChange) => {
    queueRef.current?.push(next);
  }, []);

  const capturePhoto = useCallback(
    async (options: PhotoOptions) => {
      if (serial === undefined) return;
      setPhotoBusy(true);
      setPhotoError(undefined);
      await queueRef.current?.flush();
      const result = await takeCameraPhoto(window.ghosthands, serial, photoRequestFor(options, lens));
      if (!result.ok) {
        setPhotoError(result.error);
        setPhotoBusy(false);
        return;
      }
      previewKey.current += 1;
      setPreview({ files: result.files, preview: result.preview, key: previewKey.current });
      if (previewTimerRef.current !== undefined) clearTimeout(previewTimerRef.current);
      previewTimerRef.current = setTimeout(() => {
        previewTimerRef.current = undefined;
        setPreview(undefined);
      }, PREVIEW_VISIBLE_MS);
      setPhotoBusy(false);
    },
    [serial, lens],
  );

  const cancelCountdown = useCallback(() => {
    cancelCountdownRef.current?.();
    cancelCountdownRef.current = undefined;
    setCountdown(undefined);
  }, []);

  const takePhoto = useCallback(() => {
    if (serial === undefined || photoBusy) return;
    const options = photoOptions;
    if (options.selfTimer > 0) {
      cancelCountdownRef.current?.();
      setPhotoError(undefined);
      cancelCountdownRef.current = startCountdown(
        options.selfTimer,
        (remaining) => setCountdown(remaining),
        () => {
          cancelCountdownRef.current = undefined;
          setCountdown(undefined);
          void capturePhoto(options);
        },
      );
      return;
    }
    void capturePhoto(options);
  }, [serial, photoBusy, photoOptions, capturePhoto]);

  const openFolder = useCallback(() => {
    void openCameraFolder(window.ghosthands).then((problem) => {
      if (problem !== undefined) setPhotoError(problem);
    });
  }, []);

  const toggleRecording = useCallback(() => {
    if (serial === undefined || recordBusy) return;
    setRecordError(undefined);
    setRecordBusy(true);
    const run = async (): Promise<void> => {
      if (recordingStart === undefined) {
        const result = await startCameraRecording(window.ghosthands, serial);
        if (result.ok) setRecordNow(Date.now());
        else setRecordError(result.error);
      } else {
        const result = await stopCameraRecording(window.ghosthands, serial);
        if (!result.ok) setRecordError(result.error);
      }
      setRecordBusy(false);
    };
    void run();
  }, [serial, recordBusy, recordingStart]);

  const setPhotoOption = useCallback((patch: Partial<PhotoOptions>) => {
    setPhotoOptionsState((current) => ({ ...current, ...patch }));
  }, []);

  const savePreset = useCallback(
    (name: string) => {
      if (settings === undefined) return;
      setPresets((current) => {
        const next = upsertPreset(current, name, settings);
        savePresets(browserStorage(), next);
        return next;
      });
    },
    [settings],
  );

  const deletePreset = useCallback((name: string) => {
    setPresets((current) => {
      const next = removePreset(current, name);
      savePresets(browserStorage(), next);
      return next;
    });
  }, []);

  return {
    active: hasPro && serial !== undefined && settings !== undefined && lens !== undefined,
    serial,
    lenses,
    sideLenses,
    lens,
    settings,
    measured: pro?.measured,
    photoOptions,
    changeError,
    photoError,
    recordError: recordError ?? stateRecordError,
    preview,
    photoBusy,
    countdown,
    recording: recordingStart !== undefined,
    recordBusy,
    recordingElapsedMs: recordingStart === undefined ? 0 : Math.max(0, recordNow - recordingStart),
    showGrid,
    showHistogram,
    presets,
    change,
    takePhoto,
    cancelCountdown,
    openFolder,
    toggleRecording,
    setPhotoOption,
    setShowGrid,
    setShowHistogram,
    savePreset,
    deletePreset,
  };
}
