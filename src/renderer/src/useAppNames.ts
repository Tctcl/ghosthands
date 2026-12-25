import { useEffect, useState } from "react";
import type { AppNames } from "../../shared/app-names.js";

/** What apps are called. Give the packages on screen, and missing names are read from a connected phone. */
export function useAppNames(packages: readonly string[] = []): AppNames {
  const [names, setNames] = useState<AppNames>({});
  const wanted = packages.join("\n");
  useEffect(() => {
    let active = true;
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "appNames") setNames(event.names);
    });
    window.ghosthands.appNames(wanted === "" ? [] : wanted.split("\n")).then(
      (known) => active && setNames(known),
      () => undefined,
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [wanted]);
  return names;
}
