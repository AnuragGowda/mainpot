"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { AcePose, createAce } from "./ace/animate";

export type { AcePose };

type Character = ReturnType<typeof createAce>;

interface AceProps {
  pose?: AcePose;
  /** How it arrives: popping up from below, or acting out "won" and "lost". */
  entrance?: "pop" | "react";
  /** A tap plays a jump, or replays the reaction. */
  tappable?: boolean;
  /** Read by screen readers. Without it the character is decoration. */
  label?: string;
  className?: string;
  /** Paths the server draws, for a page without script. The script draws over them. */
  children?: ReactNode;
}

function arrive(element: SVGSVGElement, ace: Character, pose: AcePose, entrance: AceProps["entrance"]) {
  if (entrance === "pop") return void ace.arrive().then(() => { element.dataset.landed = ""; });
  if (entrance === "react" && (pose === "won" || pose === "lost")) {
    ace.set("neutral");
    window.setTimeout(() => void (pose === "won" ? ace.win() : ace.lose()), 350);
    return;
  }
  if (pose === "think") void ace.think();
  else void ace.idle();
}

/** The card character. Its drawing loads after the page has painted; the box keeps its place meanwhile. */
export default function Ace({ pose = "neutral", entrance, tappable = false, label, className, children }: AceProps) {
  const svg = useRef<SVGSVGElement>(null);
  const character = useRef<Character | null>(null);
  const wanted = useRef(pose);
  const offScreen = useRef(false);

  useEffect(() => {
    const element = svg.current!;
    let cancelled = false;
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      offScreen.current = !entry.isIntersecting;
    });
    observer?.observe(element);
    void import("./ace/animate").then(({ createAce }) => {
      if (cancelled) return;
      character.current = createAce(element, wanted.current, () => !offScreen.current && !document.hidden);
      arrive(element, character.current, wanted.current, entrance);
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      character.current?.stop();
      character.current = null;
    };
  }, [entrance]);

  useEffect(() => {
    if (wanted.current === pose) return;
    wanted.current = pose;
    const ace = character.current;
    if (!ace) return;
    if (pose === "glad") void ace.done();
    else if (pose === "think") void ace.think();
    else void ace.go(pose);
  }, [pose]);

  function tap() {
    const ace = character.current;
    if (!ace) return;
    if (entrance === "react" && pose === "won") void ace.win();
    else if (entrance === "react" && pose === "lost") void ace.lose();
    else void ace.jump();
  }

  return (
    <svg ref={svg} viewBox="60 0 330 378" data-ace={pose} className={`ace ${className ?? ""}`}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      onClick={tappable ? tap : undefined}>{children}</svg>
  );
}
