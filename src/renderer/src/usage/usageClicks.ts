import { recordUsage } from "./useUsage";
import { usageControlOf, type UsageControl } from "./usageEvents";

/** The timeline control named by the closest data-usage element, if it is on the list. */
export function usageControlFromClick(target: EventTarget | null): UsageControl | undefined {
  if (!(target instanceof Element)) return undefined;
  return usageControlOf(target.closest<HTMLElement>("[data-usage]")?.dataset["usage"]);
}

function onUsageClick(event: MouseEvent): void {
  const control = usageControlFromClick(event.target);
  if (control !== undefined) recordUsage({ kind: "button", control });
}

/** One document click listener for every button marked with data-usage. Returns the remover. */
export function startUsageClicks(doc: Document = document): () => void {
  doc.addEventListener("click", onUsageClick);
  return () => doc.removeEventListener("click", onUsageClick);
}
