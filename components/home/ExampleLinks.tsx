"use client";

import { ArrowUp, ChevronDown } from "lucide-react";
import { useEffect, useRef, type MouseEvent } from "react";

const behavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Phone only. Brings the whole example into view and starts it over; without script the link still jumps there. */
export function SeeExample() {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    // The pulse is an invitation: the first scroll or tap ends it for good.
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
    document.getElementById("example")!.scrollIntoView({ behavior: behavior() });
  }

  return (
    <a ref={link} href="#example" className="hp-see" onClick={see}>
      See an example <ChevronDown aria-hidden="true" size={20} />
    </a>
  );
}

/** The way back up to the buttons, from under the example. */
export function BackToTop() {
  function up(event: MouseEvent) {
    event.preventDefault();
    document.querySelector<HTMLElement>(".hp-actions a")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: behavior() });
  }

  return (
    <a href="#top" onClick={up}>
      <ArrowUp aria-hidden="true" size={20} /> Top
    </a>
  );
}
