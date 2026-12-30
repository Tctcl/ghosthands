import { installPage } from "./index.js";

const scope = globalThis as typeof globalThis & { ghosthandsPageInstalled?: boolean };
if (scope.ghosthandsPageInstalled !== true) {
  scope.ghosthandsPageInstalled = true;
  installPage();
}
