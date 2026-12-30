import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 1024px)";

function subscribe(change: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** True where there is room for two columns. */
export function useWideScreen() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
}
