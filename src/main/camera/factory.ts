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
import { LinuxPipeWireAudioBackend, LinuxVirtualCameraBackend, nodeLinuxAudioEnvironment, nodeLinuxCameraEnvironment } from "./linux.js";
import type { SpawnCommand } from "./process.js";
import { spawnCommand } from "./process.js";
import { WindowsVbCableAudioBackend, queryWindowsSoundDevices, type WindowsAudioEnvironment } from "./windows.js";

export interface CameraBackendPlatform {
  readonly platform: string;
  readonly osRelease: string;
  readonly pathEnv: string | undefined;
  readonly exists: (path: string) => boolean;
  readonly spawn?: SpawnCommand;
  readonly linuxCamera?: LinuxCameraEnvironment;
  readonly linuxAudio?: LinuxAudioEnvironment;
  readonly windowsAudio?: WindowsAudioEnvironment;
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
  } else {
    virtualCamera = new UnavailableCameraBackend(cameraKind);
  }

  const audioKind = selectAudioBackend(platform.platform);
  let audioSink: AudioSinkBackend;
  if (audioKind === "vb-cable") {
    audioSink = new WindowsVbCableAudioBackend(
      platform.windowsAudio ?? { queryDevices: queryWindowsSoundDevices, guideUrl: CAMERA_GUIDE_URL },
    );
  } else if (audioKind === "pipewire") {
    audioSink = new LinuxPipeWireAudioBackend(
      platform.linuxAudio ?? nodeLinuxAudioEnvironment(platform.pathEnv, spawner),
    );
  } else {
    audioSink = new UnavailableAudioBackend("unsupported");
  }
  return { virtualCamera, audioSink };
}
