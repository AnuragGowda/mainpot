import { useEffect, useState } from "react";

/**
 * Whether the screen still has `rems` of height beside an element, so something
 * can stay put. Not with large text or on a short screen. Give the returned ref
 * to that element.
 */
export function useScreenRoom(rems: number, initial = false) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(initial);
  useEffect(() => {
    if (!element) return;
    const measure = () => setRoom(window.innerHeight - element.offsetHeight >= rems * parseFloat(getComputedStyle(document.documentElement).fontSize));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [element, rems]);
  return [setElement, room] as const;
}
