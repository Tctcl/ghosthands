import type { GhosthandsApi } from "../../shared/api.js";

declare global {
  interface Window {
    readonly ghosthands: GhosthandsApi;
  }
}
