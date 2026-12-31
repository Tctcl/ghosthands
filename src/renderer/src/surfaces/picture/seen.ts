import { useEffect, type RefObject } from "react";

/** How often a panel checks that nothing covers it. */
const CHECK_MS = 500;

/**
 * Whether the user can really see the page: the window isn't minimised, and nothing lies on top of it except a
 * question to the user, which the agent waits for anyway.
 */
export function isSeen(page: HTMLElement): boolean {
  if (document.visibilityState !== "visible") return false;
  const { left, top, width, height } = page.getBoundingClientRect();
  return [0.25, 0.5, 0.75].every((part) => {
    const over = document.elementFromPoint(left + width * part, top + height * part);
    return over !== null && (page.contains(over) || over.closest(".dialog-backdrop") !== null);
  });
}

/**
 * Tells the main process whether the picture is really seen, for as long as the panel is mounted. An agent stops as
 * soon as nobody can see it.
 */
export function useSeenWatch(
  elementRef: RefObject<HTMLElement | null>,
  id: string,
  watch: (id: string, shown: boolean) => Promise<void>,
): void {
  useEffect(() => {
    let told: boolean | undefined;
    const tell = (): void => {
      const element = elementRef.current;
      const seen = element !== null && isSeen(element);
      if (seen === told) return;
      told = seen;
      void watch(id, seen);
    };
    tell();
    const timer = setInterval(tell, CHECK_MS);
    document.addEventListener("visibilitychange", tell);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tell);
      void watch(id, false);
    };
  }, [elementRef, id, watch]);
}
