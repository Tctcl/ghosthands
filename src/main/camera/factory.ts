import { win32 as pathWin32 } from "node:path";
import { CAMERA_GUIDE_URL } from "../../shared/camera.js";
import {
  UnavailableAudioBackend,
  UnavailableCameraBackend,
  selectAudioBackend,
  selectCameraBackend,
  type AudioSinkBackend,
  type VirtualCameraBackend,
} from "./backend.js";
import type { LinuxAudioEnvironment, LinuxCameraEnvironment } from "./linux.js";
import { LinuxVirtualCameraBackend, nodeLinuxCameraEnvironment } from "./linux.js";
import type { SpawnCommand } from "./process.js";
import { spawnCommand } from "./process.js";
import type { WindowsAudioEnvironment } from "./windows.js";
import { WindowsHelperCameraBackend } from "./windows-helper.js";
import { LinuxPhoneMicBackend, WindowsCablePlaybackBackend } from "../audio/phone-mic-backend.js";
import { WINDOWS_AUDIO_HELPER_EXECUTABLE } from "../audio/platform.js";
import { queryWindowsAudioSnapshot } from "../audio/setup.js";

export interface CameraBackendPlatform {
  readonly platform: string;
  readonly osRelease: string;
  readonly pathEnv: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn?: SpawnCommand;
  readonly linuxCamera?: LinuxCameraEnvironment;
  readonly linuxAudio?: LinuxAudioEnvironment;
  readonly windowsAudio?: WindowsAudioEnvironment;
  /** Path to ghosthands-camera-helper.exe (resources when packaged, Cargo release output in development). */
  readonly windowsHelperPath?: string | undefined;
}

/** Picks the virtual camera and microphone backends for this platform. */
export function createCameraBackends(platform: CameraBackendPlatform): {
  readonly virtualCamera: VirtualCameraBackend;
  readonly audioSink: AudioSinkBackend;
} {
  const spawner = platform.spawn ?? spawnCommand;
  const cameraKind = selectCameraBackend(platform.platform, platform.osRelease);
  let virtualCamera: VirtualCameraBackend;
  if (cameraKind === "v4l2loopback") {
    virtualCamera = new LinuxVirtualCameraBackend(
      platform.linuxCamera ?? nodeLinuxCameraEnvironment(platform.pathEnv, spawner),
    );
  } else if (cameraKind === "mf" || cameraKind === "directshow") {
    virtualCamera = new WindowsHelperCameraBackend({
      kind: cameraKind,
      helperPath: platform.windowsHelperPath,
      exists: platform.exists,
      spawn: spawner,
    });
  } else {
    virtualCamera = new UnavailableCameraBackend(cameraKind);
  }

  const audioKind = selectAudioBackend(platform.platform);
  let audioSink: AudioSinkBackend;
  if (audioKind === "vb-cable") {
    const cameraHelper = platform.windowsHelperPath;
    const audioHelper =
      cameraHelper === undefined
        ? undefined
        : pathWin32.join(pathWin32.dirname(cameraHelper), WINDOWS_AUDIO_HELPER_EXECUTABLE);
    audioSink = new WindowsCablePlaybackBackend({
      resolveDeviceId: async () => {
        const snapshot = await queryWindowsAudioSnapshot();
        return snapshot.endpoints.find((endpoint) => endpoint.isCableInput)?.id;
      },
      helperPath: audioHelper,
      exists: platform.exists,
      spawn: spawner,
      guideUrl: CAMERA_GUIDE_URL,
    });
  } else if (audioKind === "pipewire") {
    const linux = platform.linuxAudio;
    audioSink = new LinuxPhoneMicBackend(
      linux === undefined
        ? {
            pathEnv: platform.pathEnv,
            exists: platform.exists,
            spawn: spawner,
            guideUrl: CAMERA_GUIDE_URL,
          }
        : {
            pathEnv: linux.pathEnv,
            exists: linux.exists,
            spawn: linux.spawn,
            guideUrl: linux.guideUrl ?? CAMERA_GUIDE_URL,
          },
    );
  } else {
    audioSink = new UnavailableAudioBackend("unsupported");
  }
  return { virtualCamera, audioSink };
}
