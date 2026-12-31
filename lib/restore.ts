/** Runs `reset` when Back brings the page out of the browser's memory with its old busy state. */
export function onPageRestored(reset: () => void, target: EventTarget = window) {
  const listener = (event: Event) => {
    if ((event as PageTransitionEvent).persisted) reset();
  };
  target.addEventListener("pageshow", listener);
  return () => target.removeEventListener("pageshow", listener);
}
