import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type RefObject,
} from "react";
import type { CameraFacing } from "../../../shared/camera.js";
import type { Measured } from "../../../shared/pro-camera.js";
import { CameraPreview } from "../CameraPreview";
import { Icon } from "../Icons";
import type { CameraView } from "../useCamera";
import {
  containRect,
  isCompactWidth,
  mapToPicture,
  pointInRect,
  relativeRect,
  unscaledRect,
  sameRect,
  type PicturePoint,
  type PictureRect,
} from "./geometry";
import { formatElapsed } from "./photo";
import { ProCameraSettings } from "./ProCameraSettings";
import {
  autoResetChange,
  focusFrameDuration,
  focusOutcomeAfterClick,
  focusOutcomeLabel,
  lensButtonLabel,
  lensButtonTitle,
  zoomForWheel,
} from "./scales";
import { useHistogram } from "./useHistogram";
import { useProCamera } from "./useProCamera";
import "./proCamera.css";

function rectStyle(rect: PictureRect): CSSProperties {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

export function PhotoPreviewThumb({
  preview,
  onOpen,
}: {
  readonly preview: { readonly files: readonly string[]; readonly preview: string | undefined; readonly key: number };
  readonly onOpen: () => void;
}) {
  return (
    <button
      key={preview.key}
      type="button"
      className="pro-cam-preview-thumb"
      aria-label={
        preview.preview === undefined
          ? `Open photo folder, ${preview.files.length} DNG ${preview.files.length === 1 ? "file" : "files"} saved`
          : "Open photo folder"
      }
      title="Open photo folder"
      onClick={onOpen}
    >
      {preview.preview === undefined ? (
        <>
          <span className="pro-cam-preview-type">DNG</span>
          <span className="pro-cam-preview-count">{preview.files.length}</span>
        </>
      ) : (
        <>
          <img src={preview.preview} alt="" />
          {preview.files.length > 1 && (
            <span className="pro-cam-preview-count" aria-hidden="true">
              {preview.files.length}
            </span>
          )}
        </>
      )}
    </button>
  );
}

export function PhotoButton({
  photoBusy,
  countdown,
  onTakePhoto,
  onCancelCountdown,
}: {
  readonly photoBusy: boolean;
  readonly countdown: number | undefined;
  readonly onTakePhoto: () => void;
  readonly onCancelCountdown: () => void;
}) {
  const label = photoBusy ? "Taking photo" : countdown !== undefined ? "Cancel self timer" : "Take photo";
  return (
    <button
      type="button"
      className={photoBusy ? "pro-cam-shutter is-busy" : "pro-cam-shutter"}
      aria-label={label}
      title={label}
      aria-busy={photoBusy}
      disabled={photoBusy}
      onClick={() => {
        if (countdown !== undefined) onCancelCountdown();
        else onTakePhoto();
      }}
    >
      <span className="pro-cam-shutter-ring" aria-hidden="true" />
    </button>
  );
}

export interface ProCameraOverlayProps {
  readonly camera: CameraView;
  readonly serial: string | undefined;
  readonly facing: CameraFacing;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly pictureRect: PictureRect | undefined;
  readonly compact: boolean;
}

export function ProCameraOverlay(props: ProCameraOverlayProps) {
  return <ProCameraOverlayContent key={props.serial ?? ""} {...props} />;
}

function ProCameraOverlayContent({
  camera,
  serial,
  facing,
  canvasRef,
  pictureRect,
  compact,
}: ProCameraOverlayProps) {
  const control = useProCamera(camera, serial, facing);
  const settingsId = useId();
  const [panelOpen, setPanelOpen] = useState(false);
  const [focusFrame, setFocusFrame] = useState<{ readonly point: PicturePoint; readonly measured: Measured | undefined }>();
  const interactionRef = useRef<HTMLDivElement>(null);
  const histogramRef = useRef<HTMLCanvasElement>(null);
  const zoomTargetRef = useRef(1);
  const lastWheelAtRef = useRef(0);

  useHistogram(canvasRef, histogramRef, control.showHistogram && pictureRect !== undefined);

  const outcome =
    focusFrame === undefined ? undefined : focusOutcomeAfterClick(control.measured, focusFrame.measured);

  useEffect(() => {
    if (focusFrame === undefined || outcome === undefined) return;
    const timer = setTimeout(() => setFocusFrame(undefined), focusFrameDuration(outcome));
    return () => clearTimeout(timer);
  }, [focusFrame, outcome]);

  useEffect(() => {
    if (!panelOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setPanelOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [panelOpen]);

  const settingsZoom = control.settings?.zoom;
  useEffect(() => {
    if (settingsZoom === undefined) return;
    if (Date.now() - lastWheelAtRef.current > 400) zoomTargetRef.current = settingsZoom;
  }, [settingsZoom]);

  const change = control.change;
  const active = control.active;
  const lens = control.lens;

  useEffect(() => {
    if (!active || lens === undefined || pictureRect === undefined) return;
    const element = interactionRef.current;
    if (element === null) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      if (lens.zoom[0] >= lens.zoom[1]) return;
      lastWheelAtRef.current = Date.now();
      const next = zoomForWheel(zoomTargetRef.current, event.deltaY, lens.zoom);
      zoomTargetRef.current = next;
      change({ zoom: next });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [active, lens, pictureRect, change]);

  if (!control.active || control.settings === undefined || lens === undefined) return null;
  const settings = control.settings;

  const pictureClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (!lens.focusPoint) return;
    const canvas = canvasRef.current;
    if (canvas === null || canvas.width === 0 || canvas.height === 0) return;
    const box = canvas.getBoundingClientRect();
    const point = mapToPicture(
      { left: box.left, top: box.top, width: box.width, height: box.height },
      { width: canvas.width, height: canvas.height },
      event.clientX,
      event.clientY,
    );
    if (point === undefined) return;
    setFocusFrame({ point, measured: control.measured });
    change({ focus: point });
  };

  const pictureDoubleClick = (event: MouseEvent<HTMLDivElement>): void => {
    event.preventDefault();
    setFocusFrame(undefined);
    change(autoResetChange());
  };

  const barStyle: CSSProperties | undefined =
    pictureRect === undefined
      ? undefined
      : {
          left: Math.max(0, pictureRect.left + 8),
          top: Math.max(4, pictureRect.top + pictureRect.height - 52),
          width: Math.max(0, pictureRect.width - 16),
        };

  const focusPosition =
    focusFrame === undefined || pictureRect === undefined ? undefined : pointInRect(pictureRect, focusFrame.point);
  // The open settings show their own error.
  const errors = [panelOpen ? undefined : control.changeError, control.photoError, control.recordError].filter(
    (entry): entry is string => entry !== undefined,
  );

  return (
    <>
      {control.showGrid && pictureRect !== undefined && (
        <div className="pro-cam-grid" style={rectStyle(pictureRect)} aria-hidden="true">
          <span className="pro-cam-grid-line is-v1" />
          <span className="pro-cam-grid-line is-v2" />
          <span className="pro-cam-grid-line is-h1" />
          <span className="pro-cam-grid-line is-h2" />
        </div>
      )}
      {control.showHistogram && pictureRect !== undefined && (
        <div className="pro-cam-hist" style={rectStyle(pictureRect)}>
          <canvas ref={histogramRef} width={160} height={64} role="img" aria-label="Brightness histogram" />
        </div>
      )}
      {pictureRect !== undefined && (
        <div
          ref={interactionRef}
          className="pro-cam-touch"
          style={rectStyle(pictureRect)}
          title="Click to focus, double click for automatic"
          onClick={pictureClick}
          onDoubleClick={pictureDoubleClick}
        />
      )}
      {focusFrame !== undefined && pictureRect !== undefined && focusPosition !== undefined && outcome !== undefined && (
        <div
          className={`pro-cam-focus is-${outcome}`}
          style={{ left: focusPosition.x, top: focusPosition.y }}
          role="status"
          aria-label={focusOutcomeLabel(outcome)}
        >
          {outcome === "focused" && <Icon name="check" size="xs" />}
          {outcome === "failed" && <Icon name="x" size="xs" />}
        </div>
      )}
      {control.countdown !== undefined && (
        <div
          className="pro-cam-countdown"
          style={
            pictureRect === undefined
              ? undefined
              : {
                  left: pictureRect.left + pictureRect.width / 2,
                  top: pictureRect.top + pictureRect.height / 2,
                }
          }
          role="status"
          aria-live="polite"
        >
          <span className="pro-cam-countdown-number">{control.countdown}</span>
          <span className="sr-only">seconds until the photo</span>
        </div>
      )}
      {control.preview !== undefined && (
        <PhotoPreviewThumb preview={control.preview} onOpen={control.openFolder} />
      )}
      {panelOpen && (
        <ProCameraSettings
          id={settingsId}
          controller={control}
          settings={settings}
          lens={lens}
          onClose={() => setPanelOpen(false)}
        />
      )}
      <div
        className={
          ["pro-cam-bar", pictureRect === undefined ? "" : "is-pinned", compact ? "is-compact" : ""]
            .filter((part) => part !== "")
            .join(" ")
        }
        style={barStyle}
        role="toolbar"
        aria-label="Camera controls"
      >
        {!compact && (
          <div className="pro-cam-lenses" role="group" aria-label="Lens">
            {control.sideLenses.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={entry.id === settings.lens ? "pro-cam-lens is-active" : "pro-cam-lens"}
                aria-pressed={entry.id === settings.lens}
                title={lensButtonTitle(entry, control.lenses)}
                onClick={() => change({ lens: entry.id })}
              >
                {lensButtonLabel(entry, control.lenses)}
              </button>
            ))}
          </div>
        )}
        <div className="pro-cam-actions">
          <PhotoButton
            photoBusy={control.photoBusy}
            countdown={control.countdown}
            onTakePhoto={control.takePhoto}
            onCancelCountdown={control.cancelCountdown}
          />
          <button
            type="button"
            className={control.recording ? "pro-cam-record is-recording" : "pro-cam-record"}
            aria-label={control.recording ? `Stop recording, ${formatElapsed(control.recordingElapsedMs)}` : "Start recording"}
            title={control.recording ? "Stop recording" : "Start recording"}
            aria-pressed={control.recording}
            disabled={control.recordBusy}
            onClick={control.toggleRecording}
          >
            <span className="pro-cam-record-icon" aria-hidden="true" />
            {control.recording && (
              <span className="pro-cam-record-time">{formatElapsed(control.recordingElapsedMs)}</span>
            )}
          </button>
          <button
            type="button"
            className="pro-cam-icon-btn"
            aria-label="Manual settings"
            title="Manual settings"
            aria-expanded={panelOpen}
            aria-controls={settingsId}
            onClick={() => setPanelOpen((open) => !open)}
          >
            <Icon name="sliders" size="sm" />
          </button>
        </div>
      </div>
      {errors.length > 0 && (
        <div className="pro-cam-errors" role="alert">
          {errors.map((text, index) => (
            <p key={`${index}-${text}`} className="small pro-cam-error">
              {text}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

export interface ProCameraPictureProps {
  readonly source: string | undefined;
  readonly running: boolean;
  readonly audioOnly: boolean;
  readonly problem?: string | undefined;
  readonly serial: string | undefined;
  readonly facing: CameraFacing;
  readonly camera: CameraView;
}

/** The camera picture with the pro controls on top of it. Without pro state it is only the picture. */
export function ProCameraPicture({
  source,
  running,
  audioOnly,
  problem,
  serial,
  facing,
  camera,
}: ProCameraPictureProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [pictureRect, setPictureRect] = useState<PictureRect>();
  const [compact, setCompact] = useState(false);

  const refreshLayout = useCallback(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (canvas === null || overlay === null) return;
    const overlayBox = overlay.getBoundingClientRect();
    const layoutSize = { width: overlay.offsetWidth, height: overlay.offsetHeight };
    setCompact(isCompactWidth(layoutSize.width));
    if (canvas.width <= 0 || canvas.height <= 0) {
      setPictureRect(undefined);
      return;
    }
    const canvasBox = canvas.getBoundingClientRect();
    const fitted = containRect(
      { left: canvasBox.left, top: canvasBox.top, width: canvasBox.width, height: canvasBox.height },
      { width: canvas.width, height: canvas.height },
    );
    // A panel that grows is drawn smaller than its layout, and nothing measures again when it has grown.
    const next = unscaledRect(
      relativeRect(
        { left: overlayBox.left, top: overlayBox.top, width: overlayBox.width, height: overlayBox.height },
        fitted,
      ),
      overlayBox,
      layoutSize,
    );
    setPictureRect((current) => (sameRect(current, next) ? current : next));
  }, []);

  useEffect(() => {
    refreshLayout();
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const observer =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => refreshLayout());
    if (observer !== undefined) {
      if (canvas !== null) observer.observe(canvas);
      if (overlay !== null) observer.observe(overlay);
    }
    window.addEventListener("resize", refreshLayout);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", refreshLayout);
    };
  }, [refreshLayout]);

  return (
    <CameraPreview
      source={source}
      running={running}
      audioOnly={audioOnly}
      problem={problem}
      pictureRef={canvasRef}
      onFrame={refreshLayout}
    >
      <div ref={overlayRef} className="pro-cam-overlay">
        <ProCameraOverlay
          camera={camera}
          serial={serial}
          facing={facing}
          canvasRef={canvasRef}
          pictureRect={pictureRect}
          compact={compact}
        />
      </div>
    </CameraPreview>
  );
}
