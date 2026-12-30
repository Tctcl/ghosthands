import type { ReactNode } from "react";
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
  /** Kept when Ghosthands restarts. Browsers and apps belong to an agent's session, so they aren't. */
  readonly saved: boolean;
  /** Everything the frame needs, as it is right now. Called for as long as the panel is open. */
  readonly usePanel: (props: SurfaceProps) => SurfacePanel;
}

export interface SurfaceProps {
  readonly panelId: string;
  readonly screen: ScreenRef;
  readonly selected: boolean;
  /** The rendered width is too small for more than the most important controls. */
  readonly small: boolean;
}

export interface SurfacePanel {
  /** Such as "Pixel 7 Pro", "Browser 1", "notepad". */
  readonly title: string;
  /** Such as "virtual display", the website, or the title of the app's window. */
  readonly subtitle?: string;
  readonly icon: ReactNode;
  /** The user's own colour for it. */
  readonly color?: string;
  readonly status: SurfaceStatus;
  readonly control: SurfaceControl;
  /** Short facts beside the name, such as "Saved session: work", "In OBS" or "Linked". */
  readonly chips?: readonly SurfaceChip[];
  /** Buttons in the header, most important first. The frame moves what doesn't fit into the settings popover. */
  readonly actions?: readonly SurfaceAction[];
  /** More for the settings popover, under what the frame puts there. */
  readonly settings?: ReactNode;
  /** The picture with everything on it: input, cursors, the device's own bar. It fills the space it gets. */
  readonly body: ReactNode;
  /** What the close button does besides taking the panel away, in words for its tooltip. */
  readonly closing: string;
  readonly onClose: () => void;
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
}

export interface SurfaceAction {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly pressed?: boolean;
  readonly usage?: string;
  readonly onClick?: () => void;
  /** A control with its own popover, such as sharing or recording, in place of `onClick`. */
  readonly control?: ReactNode;
}
