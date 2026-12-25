import { describe, expect, it } from "vitest";
import { parseAppList, withAppNames } from "./app-names.js";

const LIST = `[server] INFO: Device: [Google] google Pixel 9 (Android 17)
[server] INFO: List of apps:
    * Calculator                     com.google.android.calculator
    * Uhr                            com.google.android.deskclock
    - Clash Royale                   com.supercell.clashroyale
    - A name that is much longer than thirty characters
                                     com.example.longname
    - Not a package                  nonsense
`;

describe("app names", () => {
  it("reads the phone's list", () => {
    expect(parseAppList(LIST)).toEqual({
      "com.google.android.calculator": "Calculator",
      "com.google.android.deskclock": "Uhr",
      "com.supercell.clashroyale": "Clash Royale",
      "com.example.longname": "A name that is much longer than thirty characters",
    });
    expect(parseAppList("java.lang.IllegalStateException: no\n")).toEqual({});
  });

  it("replaces known packages only", () => {
    const names = parseAppList(LIST);
    expect(withAppNames("opened com.google.android.calculator", names)).toBe("opened Calculator");
    expect(withAppNames("opened com.other.app and constructor.name", names)).toBe("opened com.other.app and constructor.name");
  });
});
