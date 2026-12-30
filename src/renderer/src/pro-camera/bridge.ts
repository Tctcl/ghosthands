import type { GhosthandsApi } from "../../../shared/api.js";
import type { Lens, PhotoRequest, ProChange, ProSettings } from "../../../shared/pro-camera.js";

/** The bridge calls the pro camera controls need. */
export type ProCameraBridge = Pick<
  GhosthandsApi,
  "cameraLenses" | "cameraChange" | "cameraPhoto" | "cameraRecordStart" | "cameraRecordStop" | "openCameraFolder"
>;

export type CameraChangeResult = { readonly ok: true; readonly settings: ProSettings } | { readonly ok: false; readonly error: string };
export type CameraPhotoResult =
  | { readonly ok: true; readonly files: readonly string[]; readonly preview: string | undefined }
  | { readonly ok: false; readonly error: string };
export type CameraRecordResult = { readonly ok: true } | { readonly ok: false; readonly error: string };
export type CameraRecordStopResult = { readonly ok: true; readonly files: readonly string[] } | { readonly ok: false; readonly error: string };

function plainError(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message.trim() !== "") return cause.message;
  if (typeof cause === "string" && cause.trim() !== "") return cause;
  return fallback;
}

function resultError(error: string, fallback: string): string {
  return error.trim() === "" ? fallback : error;
}

export async function loadLenses(bridge: ProCameraBridge, serial: string): Promise<readonly Lens[] | undefined> {
  try {
    const result = await bridge.cameraLenses(serial);
    if (!result.ok || result.lenses.length === 0) return undefined;
    return result.lenses;
  } catch {
    return undefined;
  }
}

export async function sendCameraChange(
  bridge: ProCameraBridge,
  serial: string,
  change: ProChange,
): Promise<CameraChangeResult> {
  try {
    const result = await bridge.cameraChange(serial, change);
    if (result.ok) return result;
    return { ok: false, error: resultError(result.error, "The camera did not accept that change.") };
  } catch (cause) {
    return { ok: false, error: plainError(cause, "The camera did not accept that change.") };
  }
}

export async function takeCameraPhoto(
  bridge: ProCameraBridge,
  serial: string,
  request: PhotoRequest,
): Promise<CameraPhotoResult> {
  try {
    const result = await bridge.cameraPhoto(serial, request);
    if (result.ok) return { ok: true, files: result.files, preview: result.preview };
    return { ok: false, error: resultError(result.error, "The photo could not be taken.") };
  } catch (cause) {
    return { ok: false, error: plainError(cause, "The photo could not be taken.") };
  }
}

export async function startCameraRecording(bridge: ProCameraBridge, serial: string): Promise<CameraRecordResult> {
  try {
    const result = await bridge.cameraRecordStart(serial);
    if (result.ok) return { ok: true };
    return { ok: false, error: resultError(result.error, "Recording could not start.") };
  } catch (cause) {
    return { ok: false, error: plainError(cause, "Recording could not start.") };
  }
}

export async function stopCameraRecording(
  bridge: ProCameraBridge,
  serial: string,
): Promise<CameraRecordStopResult> {
  try {
    const result = await bridge.cameraRecordStop(serial);
    if (result.ok) return { ok: true, files: result.files };
    return { ok: false, error: resultError(result.error, "Recording could not stop.") };
  } catch (cause) {
    return { ok: false, error: plainError(cause, "Recording could not stop.") };
  }
}

/** Opens the folder with the camera files. Returns a plain message when that fails. */
export async function openCameraFolder(bridge: ProCameraBridge): Promise<string | undefined> {
  try {
    await bridge.openCameraFolder();
    return undefined;
  } catch (cause) {
    return plainError(cause, "Could not open the photo folder.");
  }
}
