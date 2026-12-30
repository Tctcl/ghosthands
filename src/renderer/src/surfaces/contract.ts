import type { ReactNode } from "react";
import type { DoctorTarget, Device } from "../../../shared/devices.js";
import type { QuarterTurn } from "../../../shared/screen.js";
import type { ScreenRef, ScreenRefKind } from "../canvas/screens";

/**
 * What a kind of device brings to its panel on the canvas. The frame is the same for all of them: name, who is in
 * control, moving, resizing, selecting, the settings popover, closing, small sizes and questions to the user. A
 * surface never draws its own frame, header or close button, so every device looks and works the same.
 *
 * One folder per device in `surfaces/`, listed once in `surfaces/index.ts`. Nothing else in the window asks what kind
 * a panel is.
 */
export interface Surface {
  readonly kinds: readonly ScreenRefKind[];
  /** The cells a new panel asks for. */
  readonly size: (screen: ScreenRef) => { readonly w: number; readonly h: number };
  /** The content width divided by height the panel keeps when resized, for a panel with a picture. */
  readonly contentAspect?: (screen: ScreenRef) => number | undefined;
  /** The picture's own width divided by height, for panels that hold a picture. */
  readonly pictureAspect?: (screen: ScreenRef) => number | undefined;
  /** The fixed height above the picture (header, tabs or note) that the aspect leaves out. */
  readonly chromeHeight?: (screen: ScreenRef) => number;
  /** Kept when Ghosthands restarts. Browsers and apps belong to an agent's session, so they aren't. */
  readonly saved: boolean;
  /** The device doctor target for this panel, for its warning chip. */
  readonly doctorTarget?: (screen: ScreenRef, device: Device | undefined) => DoctorTarget | undefined;
  /** Everything the frame needs, as it is right now. Called for as long as the panel is open. */
  readonly usePanel: (props: SurfaceProps) => SurfacePanel;
}

export interface SurfaceProps {
  readonly panelId: string;
  readonly screen: ScreenRef;
  readonly selected: boolean;
  /** The rendered width is too small for more than the most important controls. */
  readonly small: boolean;
  /** Closes the settings popover, for rows that open something else. */
  readonly closeSettings?: () => void;
}

export interface SurfacePanel {
  /** Such as "Pixel 7 Pro", "wikipedia.org" or "notepad". */
  readonly title: string;
  /** The full name in a tooltip, such as "Browser 1 · wikipedia.org". */
  readonly titleTooltip?: string;
  /** Such as "virtual display", "In your Chrome", or the title of the app's window. */
  readonly subtitle?: string;
  readonly icon: ReactNode;
  /** The user's own colour for it. */
  readonly color?: string;
  /** Extra CSS class for the panel, such as the kind of device it shows. */
  readonly className?: string;
  readonly status: SurfaceStatus;
  readonly control: SurfaceControl;
  /** Short facts beside the name, such as "Saved session: work", "In OBS" or "Linked". */
  readonly chips?: readonly SurfaceChip[];
  /** Small marks shown while the panel rests, such as a live source or audio in use. */
  readonly indicators?: readonly SurfaceIndicator[];
  /** Buttons in the header, most important first. The frame moves what doesn't fit into the settings popover. */
  readonly actions?: readonly SurfaceAction[];
  /** A checkbox in the header for tools that pick panels. */
  readonly tick?: SurfaceTick;
  /** More for the settings popover, under what the frame puts there. */
  readonly settings?: ReactNode;
  /** The picture with everything on it: input, cursors, the device's own bar. It fills the space it gets. */
  readonly body: ReactNode;
  /** How far the picture is turned in the window, for prompts that point at it. */
  readonly turn?: QuarterTurn;
  /** What the close button does besides taking the panel away, in words for its tooltip. */
  readonly closing: string;
  readonly onClose: () => void;
  /** Called when the settings popover opens, so a surface can close its own menu. */
  readonly onSettingsOpen?: () => void;
}

export type SurfaceStatus =
  | { readonly kind: "live" }
  | { readonly kind: "idle"; readonly label: string }
  | { readonly kind: "warning"; readonly label: string; readonly onOpen?: () => void }
  | { readonly kind: "gone"; readonly label: string };

/** Who uses it. The same words and the same button on every device. */
export interface SurfaceControl {
  /** The agent that uses it now, with its colour. */
  readonly agent?: { readonly name: string; readonly slot: number };
  readonly by: "you" | "agent" | "nobody";
  /** Whether agents may use it. False after "Keep control" or "Agents allowed" off. */
  readonly agentsAllowed: boolean;
  /** Missing where the user can't decide it here. */
  readonly onAgentsAllowed?: (allowed: boolean) => void;
}

export interface SurfaceChip {
  readonly id: string;
  readonly text: string;
  readonly title?: string;
  readonly live?: boolean;
  readonly icon?: ReactNode;
  readonly onClick?: () => void;
  readonly usage?: string;
  readonly tone?: "default" | "warning";
}

export interface SurfaceIndicator {
  readonly id: string;
  readonly title: string;
  readonly icon: ReactNode;
  readonly live?: boolean;
}

export interface SurfaceTick {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: () => void;
}

export interface SurfaceAction {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  readonly icon: ReactNode;
  readonly className?: string;
  readonly pressed?: boolean;
  readonly usage?: string;
  readonly onClick?: () => void;
  /** A control with its own popover, such as sharing or recording, in place of `onClick`. */
  readonly control?: ReactNode;
  /** Actions that belong together under one label, like a row of choices. */
  readonly group?: SurfaceActionGroup;
}

export interface SurfaceActionGroup {
  readonly id: string;
  readonly label: string;
  readonly className?: string;
}
