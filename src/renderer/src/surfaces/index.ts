import type { ScreenRef, ScreenRefKind } from "../canvas/screens";
import { cameraSurface } from "./camera";
import type { Surface } from "./contract";
import { missingSurface } from "./missing";
import { phoneSurface } from "./phone";
import { switchSurface } from "./switch";

// Browser and app surfaces live in ./browser and ./app. Import browserSurface and appSurface
// here and add them to SURFACES when they land.

export const SURFACES: readonly Surface[] = [phoneSurface, cameraSurface, switchSurface];

export function surfaceForKind(kind: ScreenRefKind): Surface | undefined {
  return SURFACES.find((surface) => surface.kinds.includes(kind));
}

export function surfaceFor(screen: ScreenRef): Surface | undefined {
  return surfaceForKind(screen.kind);
}

export { missingSurface };
export type { Surface } from "./contract";
