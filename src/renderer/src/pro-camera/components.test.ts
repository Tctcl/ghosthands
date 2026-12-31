import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CameraModeState } from "../../../shared/camera.js";
import type { Lens } from "../../../shared/pro-camera.js";
import { PhotoButton, PhotoPreviewThumb, ProCameraOverlay, ProCameraPicture } from "./ProCameraOverlay";
import { ProCameraSettings } from "./ProCameraSettings";
import { BACK_LENSES, makeLens, makeMeasured, makeSettings } from "./fixtures";
import { DEFAULT_PHOTO_OPTIONS } from "./photo";
import type { ProCameraController } from "./useProCamera";
import type { CameraView } from "../useCamera";

function fakeCamera(state: CameraModeState | undefined): CameraView {
  return {
    state,
    info: undefined,
    stream: { status: "running" },
    start: async () => ({ ok: true }),
    stop: async () => undefined,
    refreshInfo: async () => undefined,
  };
}

function stateWithPro(overrides: Partial<CameraModeState> = {}): CameraModeState {
  return {
    running: true,
    serial: "SERIAL",
    mic: false,
    phoneSpeaker: false,
    cameraFacing: "back",
    pro: {
      lenses: BACK_LENSES,
      settings: makeSettings(),
      measured: makeMeasured(),
    },
    ...overrides,
  };
}

function makeController(overrides: Partial<ProCameraController> = {}): ProCameraController {
  const lens = makeLens();
  return {
    active: true,
    serial: "SERIAL",
    lenses: BACK_LENSES,
    sideLenses: BACK_LENSES,
    lens,
    settings: makeSettings(),
    measured: makeMeasured(),
    photoOptions: DEFAULT_PHOTO_OPTIONS,
    changeError: undefined,
    photoError: undefined,
    recordError: undefined,
    preview: undefined,
    photoBusy: false,
    countdown: undefined,
    recording: false,
    recordBusy: false,
    recordingElapsedMs: 0,
    showGrid: false,
    showHistogram: false,
    presets: [],
    change: () => undefined,
    takePhoto: () => undefined,
    cancelCountdown: () => undefined,
    openFolder: () => undefined,
    toggleRecording: () => undefined,
    setPhotoOption: () => undefined,
    setShowGrid: () => undefined,
    setShowHistogram: () => undefined,
    savePreset: () => undefined,
    deletePreset: () => undefined,
    ...overrides,
  };
}

describe("camera controls on the picture", () => {
  it("looks like the plain camera without pro state", () => {
    const html = renderToStaticMarkup(
      createElement(ProCameraPicture, {
        source: undefined,
        running: false,
        audioOnly: false,
        serial: "SERIAL",
        facing: "back",
        camera: fakeCamera({ running: false, serial: "SERIAL", mic: false, phoneSpeaker: false }),
      }),
    );
    expect(html).toContain("camera-preview");
    expect(html).not.toContain("pro-cam-bar");
    expect(html).not.toContain("Take photo");
    expect(html).not.toContain("Manual settings");
  });

  it("always shows lenses, photo, record and manual settings with pro state", () => {
    const html = renderToStaticMarkup(
      createElement(ProCameraPicture, {
        source: undefined,
        running: true,
        audioOnly: false,
        serial: "SERIAL",
        facing: "back",
        camera: fakeCamera(stateWithPro()),
      }),
    );
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Camera controls"');
    expect(html).toContain(">Auto</button>");
    expect(html).toContain(">0.5x</button>");
    expect(html).toContain(">2x</button>");
    expect(html).toContain(">5x</button>");
    expect(html).toContain('aria-label="Take photo"');
    expect(html).toContain('aria-label="Start recording"');
    expect(html).toContain('aria-label="Manual settings"');
  });

  it("shows fewer controls in a small panel instead of squeezing them", () => {
    const html = renderToStaticMarkup(
      createElement(ProCameraOverlay, {
        camera: fakeCamera(stateWithPro()),
        serial: "SERIAL",
        facing: "back",
        canvasRef: createRef<HTMLCanvasElement>(),
        pictureRect: undefined,
        compact: true,
      }),
    );
    expect(html).toContain("is-compact");
    expect(html).not.toContain("pro-cam-lenses");
    expect(html).not.toContain("0.5x");
    expect(html).toContain('aria-label="Take photo"');
    expect(html).toContain('aria-label="Start recording"');
    expect(html).toContain('aria-label="Manual settings"');
  });

  it("shows the file type and count instead of an empty image for RAW only photos", () => {
    const html = renderToStaticMarkup(
      createElement(PhotoPreviewThumb, {
        preview: { files: ["/c/a.dng", "/c/b.dng"], preview: undefined, key: 1 },
        onOpen: () => undefined,
      }),
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("src=");
    expect(html).toContain(">DNG<");
    expect(html).toContain(">2<");
    expect(html).toContain("2 DNG files saved");

    const jpeg = renderToStaticMarkup(
      createElement(PhotoPreviewThumb, {
        preview: { files: ["/c/a.jpg"], preview: "data:image/jpeg;base64,AA==", key: 2 },
        onOpen: () => undefined,
      }),
    );
    expect(jpeg).toContain('<img src="data:image/jpeg;base64,AA=="');
  });

  it("shows the busy state on the photo button while a photo is taken", () => {
    const html = renderToStaticMarkup(
      createElement(PhotoButton, {
        photoBusy: true,
        countdown: undefined,
        onTakePhoto: () => undefined,
        onCancelCountdown: () => undefined,
      }),
    );
    expect(html).toContain('class="pro-cam-shutter is-busy"');
    expect(html).toContain('aria-label="Taking photo"');
    expect(html).toContain('title="Taking photo"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("disabled");
    const idle = renderToStaticMarkup(
      createElement(PhotoButton, {
        photoBusy: false,
        countdown: undefined,
        onTakePhoto: () => undefined,
        onCancelCountdown: () => undefined,
      }),
    );
    expect(idle).toContain('aria-label="Take photo"');
    expect(idle).not.toContain("is-busy");
  });

  it("shows a recording error from the camera state", () => {
    const html = renderToStaticMarkup(
      createElement(ProCameraOverlay, {
        camera: fakeCamera(stateWithPro({ recordError: "The video file could not be written." })),
        serial: "SERIAL",
        facing: "back",
        canvasRef: createRef<HTMLCanvasElement>(),
        pictureRect: undefined,
        compact: false,
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("The video file could not be written.");
  });

  it("starts with the record button off and no error messages", () => {
    const camera = fakeCamera(stateWithPro());
    const html = renderToStaticMarkup(
      createElement(ProCameraOverlay, {
        camera,
        serial: "SERIAL",
        facing: "back",
        canvasRef: createRef<HTMLCanvasElement>(),
        pictureRect: undefined,
        compact: false,
      }),
    );
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain("Stop recording");
    expect(html).not.toContain('role="alert"');
  });
});

describe("manual settings panel", () => {
  it("shows every control a full lens supports, with auto and measured values", () => {
    const lens = makeLens({
      video: [
        { width: 1920, height: 1080, maxFps: 60 },
        { width: 1280, height: 720, maxFps: 30 },
      ],
    });
    const html = renderToStaticMarkup(
      createElement(ProCameraSettings, {
        controller: makeController({ lens }),
        settings: makeSettings(),
        lens,
        onClose: () => undefined,
      }),
    );
    for (const text of [
      "Manual settings",
      "Reset",
      "Product",
      "Portrait",
      "Night",
      "Moving",
      "Document",
      "ISO",
      "Auto (400)",
      "Shutter",
      "Auto (1/125 s)",
      "Exposure",
      "Focus",
      "Auto (50 cm)",
      "White balance",
      "Daylight",
      "Kelvin",
      "Zoom",
      "Light",
      "Stabilisation",
      "Noise reduction",
      "Sharpening",
      "Lock exposure",
      "Lock white balance",
      "Size",
      "Frame rate",
      "Bitrate",
      "Photo format",
      "JPEG and RAW",
      "Burst",
      "Bracket",
      "Self-timer",
      "Grid (thirds)",
      "Histogram",
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('aria-label="ISO auto"');
    expect(html).toContain('aria-label="Shutter auto"');
    expect(html).toContain('aria-label="Focus auto"');
    expect(html).toContain('aria-label="White balance auto"');
    expect(html).toContain('type="range"');
  });

  it("shows how close the lens can focus in the focus part and on the lens buttons", () => {
    const lens = makeLens({ id: "0:7", automatic: false, equivalentMm: 120, nearestFocus: 1.25 });
    const lenses = [...BACK_LENSES.filter((entry) => entry.id !== "0:7"), lens];
    const html = renderToStaticMarkup(
      createElement(ProCameraSettings, {
        controller: makeController({ lenses, sideLenses: lenses }),
        settings: makeSettings({ lens: "0:7" }),
        lens,
        onClose: () => undefined,
      }),
    );
    expect(html).toContain("Sharp from 80 cm");
    expect(html).toContain('title="5x, sharp from 80 cm"');
    expect(html).toContain("brightening after the sensor.");
  });

  it("does not show what a lens cannot do", () => {
    const lens: Lens = {
      id: "0",
      facing: "back",
      automatic: true,
      equivalentMm: 24,
      aperture: 1.68,
      zoom: [1, 1],
      nearestFocus: 0,
      focusPoint: false,
      whiteBalance: [],
      kelvin: false,
      stabilization: ["off"],
      processing: ["off"],
      torchLevels: 0,
      raw: false,
      video: [{ width: 1920, height: 1080, maxFps: 30 }],
      photo: [{ width: 4080, height: 3072 }],
    };
    const html = renderToStaticMarkup(
      createElement(ProCameraSettings, {
        controller: makeController({ lens }),
        settings: makeSettings(),
        lens,
        onClose: () => undefined,
      }),
    );
    for (const text of [
      "ISO",
      "Shutter",
      "Exposure",
      "Focus",
      "White balance",
      "Light",
      "Stabilisation",
      "Noise reduction",
      "Sharpening",
      "Photo format",
    ]) {
      expect(html).not.toContain(text);
    }
    expect(html).toContain("Bitrate");
    expect(html).toContain("Burst");
  });

  it("lists saved presets and shows errors where the settings are", () => {
    const controller = makeController({
      changeError: "The lens cannot change ISO while it records.",
      presets: [{ name: "Studio", settings: makeSettings({ iso: 200 }) }],
    });
    const html = renderToStaticMarkup(
      createElement(ProCameraSettings, {
        controller,
        settings: makeSettings(),
        lens: makeLens(),
        onClose: () => undefined,
      }),
    );
    expect(html).toContain("Studio");
    expect(html).toContain('aria-label="Delete preset Studio"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("The lens cannot change ISO while it records.");
  });

  it("marks grid and histogram switches as on", () => {
    const html = renderToStaticMarkup(
      createElement(ProCameraSettings, {
        controller: makeController({ showGrid: true, showHistogram: true }),
        settings: makeSettings(),
        lens: makeLens(),
        onClose: () => undefined,
      }),
    );
    expect(html.match(/checked=""/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
