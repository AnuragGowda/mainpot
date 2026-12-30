"use client";

import { useEffect, useRef } from "react";
import type { AcePose, Character } from "./ace/character";

export type { AcePose };

interface AceProps {
  pose?: AcePose;
  /** How it arrives: walking in from the right, or acting out a result. */
  entrance?: "walk" | "react";
  /** A tap plays a jump, or replays the reaction. */
  tappable?: boolean;
  /** Read by screen readers. Without it the character is decoration. */
  label?: string;
  className?: string;
}

function react(ace: Character, pose: AcePose) {
  ace.set("neutral");
  if (pose === "won") ace.win();
  else if (pose === "lost") ace.lose();
  else ace.even();
}

function arrive(ace: Character, pose: AcePose, entrance: AceProps["entrance"]) {
  if (entrance === "walk") ace.walk(620, 9);
  else if (entrance === "react") react(ace, pose);
  else if (pose === "think") ace.think();
  else ace.idle();
}

/** The card character. Its drawing loads after the page has painted; the box keeps its place meanwhile. */
export default function Ace({ pose = "neutral", entrance, tappable = false, label, className }: AceProps) {
  const svg = useRef<SVGSVGElement>(null);
  const character = useRef<Character | null>(null);
  const wanted = useRef(pose);

  useEffect(() => {
    const element = svg.current!;
    let cancelled = false;
    void import("./ace/character").then(({ ACE }) => {
      if (cancelled) return;
      character.current = ACE(element, wanted.current);
      arrive(character.current, wanted.current, entrance);
    });
    return () => {
      cancelled = true;
      character.current?.stop();
      character.current = null;
    };
  }, [entrance]);

  useEffect(() => {
    if (wanted.current === pose) return;
    wanted.current = pose;
    const ace = character.current;
    if (!ace) return;
    if (pose === "glad") ace.done();
    else if (pose === "think") ace.think();
    else ace.go(pose);
  }, [pose]);

  function tap() {
    const ace = character.current;
    if (!ace) return;
    if (entrance === "react") react(ace, pose);
    else ace.jump();
  }

  return (
    <svg ref={svg} viewBox="60 0 330 378" data-ace={pose} className={`ace ${className ?? ""}`}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      onClick={tappable ? tap : undefined} />
  );
}
