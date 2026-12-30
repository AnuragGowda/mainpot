export type AcePose = "neutral" | "hero" | "wait" | "think" | "won" | "lost" | "even" | "bad" | "good" | "glad";

export interface Character {
  set(pose: AcePose): void;
  go(pose: AcePose): void;
  win(): void;
  lose(): void;
  even(): void;
  walk(distance: number, steps: number): void;
  think(): void;
  done(): void;
  jump(): void;
  idle(): void;
  /** Ends every movement and timer. */
  stop(): void;
}

/** Draws into an empty `<svg>` in the given pose. */
export function ACE(svg: SVGSVGElement, pose: AcePose): Character;
