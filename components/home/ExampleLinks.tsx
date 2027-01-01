"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, type MouseEvent } from "react";

/** Phone only. Brings the whole example into view and starts it over; without script the link still jumps there. */
export function SeeExample() {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // The dipping arrow is an invitation: the first scroll or tap ends it for good.
    const events = ["scroll", "pointerdown"];
    const hush = () => {
      link.current?.classList.add("quiet");
      events.forEach((event) => window.removeEventListener(event, hush));
    };
    events.forEach((event) => window.addEventListener(event, hush, { passive: true }));
    if (window.scrollY > 0) hush();
    return () => events.forEach((event) => window.removeEventListener(event, hush));
  }, []);

  function see(event: MouseEvent) {
    event.preventDefault();
    const heading = document.getElementById("example-heading")!;
    heading.focus({ preventScroll: true });
    heading.dispatchEvent(new Event("restart", { bubbles: true }));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // It plays only with its table on screen. Where the card is taller than that, go to the table.
    const section = document.getElementById("example")!;
    const card = section.querySelector<HTMLElement>(".st")!;
    (card.offsetHeight > window.innerHeight ? card.querySelector(".view")! : section).scrollIntoView({ behavior: still ? "auto" : "smooth" });
  }

  return (
    <a ref={link} href="#example" className="hp-see" onClick={see}>
      See an example <ChevronDown aria-hidden="true" size={20} />
    </a>
  );
}
