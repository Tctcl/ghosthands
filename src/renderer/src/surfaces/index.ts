import type { ScreenRef, ScreenRefKind } from "../canvas/screens";
import { appSurface } from "./app";
import { browserSurface } from "./browser";
import { cameraSurface } from "./camera";
import type { Surface } from "./contract";
import { missingSurface } from "./missing";
import { phoneSurface } from "./phone";
import { switchSurface } from "./switch";

export const SURFACES: readonly Surface[] = [phoneSurface, cameraSurface, switchSurface, browserSurface, appSurface];

export function surfaceForKind(kind: ScreenRefKind): Surface | undefined {
  return SURFACES.find((surface) => surface.kinds.includes(kind));
}

export function surfaceFor(screen: ScreenRef): Surface | undefined {
  return surfaceForKind(screen.kind);
}

export { missingSurface };
export type { Surface } from "./contract";
