import { useEffect } from "react";
import type { AppView } from "../views/routing";
import { startUsageClicks } from "./usageClicks";
import { usageFeatureForView, usagePageForView } from "./usageEvents";
import { recordUsage } from "./useUsage";

/** Reports page and feature opens for the current view, and starts the button listener once. */
export function useUsageEvents(view: AppView): void {
  const page = usagePageForView(view);
  const feature = usageFeatureForView(view);

  useEffect(() => {
    recordUsage({ kind: "page_opened", page });
  }, [page]);

  useEffect(() => {
    if (feature !== undefined) recordUsage({ kind: "feature_opened", feature });
  }, [feature]);

  useEffect(() => startUsageClicks(), []);
}
