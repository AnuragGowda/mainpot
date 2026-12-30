"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Ace, { type AcePose } from "@/components/Ace";
import { STORY_POSE } from "@/components/home/story";

/** Matches the desktop breakpoint of home.css. */
const DESKTOP = "(min-width: 900px)";

function subscribe(change: () => void) {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** On a computer the card walks in, stands, and reacts to the story; on a phone it peeks from behind the band. */
export default function HeroAce() {
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia(DESKTOP).matches, () => false);
  const [pose, setPose] = useState<AcePose>("hero");
  useEffect(() => {
    if (!desktop) return;
    const follow = (event: Event) => setPose((event as CustomEvent<AcePose | undefined>).detail ?? "hero");
    window.addEventListener(STORY_POSE, follow);
    return () => window.removeEventListener(STORY_POSE, follow);
  }, [desktop]);
  return (
    <span className="hp-ace">
      <Ace pose={pose} entrance={desktop ? "walk" : undefined} tappable label="Ace, the Mainpot card" />
    </span>
  );
}
