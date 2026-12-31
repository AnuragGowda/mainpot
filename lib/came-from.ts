let current: string | null = null;
let previous: string | null = null;

/** Kept by Providers, since a link inside the app leaves document.referrer as it was. */
export function visited(path: string) {
  if (path === current) return;
  previous = current;
  current = path;
}

/** A back arrow's click: returns to You or home if that is where the screen was opened from, else follows the link. */
export function backToOrigin(event: { preventDefault: () => void }) {
  let from = previous;
  if (from === null && document.referrer) {
    const referrer = new URL(document.referrer);
    if (referrer.origin === window.location.origin) from = referrer.pathname;
  }
  if ((from !== "/" && from !== "/dashboard") || window.history.length < 2) return;
  event.preventDefault();
  window.history.back();
}
