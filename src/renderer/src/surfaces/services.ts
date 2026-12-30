import { createContext, createElement, useContext, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { PermissionAnswer, PermissionPrompt } from "../../../shared/agents.js";
import type { CameraFacing } from "../../../shared/camera.js";
import type { Device } from "../../../shared/devices.js";
import type { DeviceLook } from "../../../shared/looks.js";
import type { BroadcastInput } from "../../../shared/screen.js";
import type { AppSettings } from "../../../shared/settings.js";
import type { ScreenGameProps } from "../GameOverlay";
import type { ControlView } from "../useControl";
import type { DualCameraView } from "../useDualCamera";
import type { CanvasPanel, ResizeEdge } from "../canvas/layout";
import type { AgentPoint } from "../canvas/useAgentPoints";
import type { AudioRoutingState } from "../canvas/useAudioRouting";

export interface PanelPrompt {
  readonly prompt: PermissionPrompt;
  readonly point: AgentPoint;
}

/** This panel's part in "Many phones". Set while that tool is open, for screens that take input. */
export interface PanelMany {
  readonly picked: boolean;
  readonly onToggle: () => void;
  /** Set while input on this panel goes to every ticked screen. */
  readonly onBroadcast: ((input: BroadcastInput) => void) | undefined;
}

export type PanelSourceTarget = "screen" | "front" | "back";

/** What the canvas shares with each panel and its surface. */
export interface SurfaceServices {
  readonly panel: CanvasPanel;
  readonly selected: boolean;
  readonly dragging: boolean;
  readonly style: CSSProperties;
  readonly device: Device | undefined;
  readonly deviceName: string;
  readonly look: DeviceLook | undefined;
  readonly doctorWarnings: number;
  readonly dualCamera: DualCameraView;
  readonly audio: AudioRoutingState;
  readonly control: ControlView;
  readonly audioDefaults: AppSettings["audio"];
  readonly cameraProblem: string | undefined;
  readonly game: ScreenGameProps | undefined;
  readonly many: PanelMany | undefined;
  readonly inlinePrompts: readonly PanelPrompt[];
  readonly onClose: () => void;
  readonly onOpenGames: (panelId: string) => void;
  readonly onCombine: (source: string) => void;
  readonly onAnswerPrompt: (id: string, answer: PermissionAnswer) => void;
  readonly onSwitchSource: (panelId: string, target: PanelSourceTarget) => void;
  /** Resolves to false when the camera did not start. */
  readonly onStartCamera: (serial: string, facing: CameraFacing) => Promise<boolean>;
  readonly onStopCamera: (serial: string) => void;
  readonly onStartDualCamera: (serial: string) => void;
  readonly onStopDualCamera: (serial: string) => void;
  /** Unlock the device with its saved PIN; shown only when one is saved. */
  readonly onUnlock: ((serial: string) => void) | undefined;
  readonly onOpenAudio: (deviceKey: string) => void;
  readonly onOpenWorkspace: (deviceKey: string) => void;
  readonly onUserInput: (serial: string) => void;
  readonly onSelect: (panelId: string) => void;
  readonly onMoveStart: (panelId: string, event: ReactPointerEvent<HTMLElement>) => void;
  readonly onResizeStart: (panelId: string, event: ReactPointerEvent<HTMLElement>, edge: ResizeEdge) => void;
}

const SurfaceServicesContext = createContext<SurfaceServices | undefined>(undefined);

export function SurfaceServicesProvider({
  value,
  children,
}: {
  readonly value: SurfaceServices;
  readonly children: ReactNode;
}) {
  return createElement(SurfaceServicesContext.Provider, { value }, children);
}

export function useSurfaceServices(): SurfaceServices {
  const value = useContext(SurfaceServicesContext);
  if (value === undefined) {
    throw new Error("Surface services are missing. Render panels inside SurfaceServicesProvider.");
  }
  return value;
}
