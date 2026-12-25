/** How an agent's cursor can look. The ghost, its outline and its name label always stay, so it is never hard to spot. */
export const CURSOR_COLORS = ["mint", "amber", "pink", "sky", "violet", "lime"] as const;
export const CURSOR_HATS = ["none", "crown", "party", "bow", "flower", "halo", "top_hat"] as const;
export const CURSOR_FACES = ["normal", "happy", "sleepy", "wink", "love", "cool"] as const;

export type CursorColor = (typeof CURSOR_COLORS)[number];
export type CursorHat = (typeof CURSOR_HATS)[number];
export type CursorFace = (typeof CURSOR_FACES)[number];

export interface CursorLook {
  readonly hat: CursorHat;
  readonly face: CursorFace;
}

export const DEFAULT_CURSOR_LOOK: CursorLook = { hat: "none", face: "normal" };

/** A colour is the agent's slot everywhere in the window: --agent-1 is mint, --agent-2 amber, and so on. */
export const slotOfColor = (color: CursorColor): number => CURSOR_COLORS.indexOf(color) + 1;
export const colorOfSlot = (slot: number): CursorColor => CURSOR_COLORS[slot - 1] ?? "mint";
