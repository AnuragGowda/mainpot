"use client";

import { useSyncExternalStore } from "react";
import Ace from "@/components/Ace";

/** Matches the desktop breakpoint of home.css. */
const DESKTOP = "(min-width: 900px)";

function subscribe(change: () => void) {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

/** On a computer the card walks in and stands; on a phone it peeks from behind the band. */
export default function HeroAce() {
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia(DESKTOP).matches, () => false);
  return (
    <span className="hp-ace">
      <Ace entrance={desktop ? "walk" : undefined} tappable label="Ace, the Mainpot card" />
    </span>
  );
}
