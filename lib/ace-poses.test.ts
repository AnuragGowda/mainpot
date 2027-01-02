import { describe, expect, it } from "vitest";
import { DRAWINGS } from "@/components/ace/drawing";
import { FLOOR, POSES } from "@/components/ace/poses";

const shape = (frame: number[][]) => frame.map((values) => values.length);

describe("Ace's poses", () => {
  // He moves from one drawing to another number by number, so all must be built alike.
  it.each(Object.entries(POSES))("%s can be reached from the standing drawing", (name, pose) => {
    for (const frame of [pose.rest, ...pose.moves.flat()]) {
      expect(shape(frame)).toEqual(shape(DRAWINGS.neutral));
      expect(frame.flat().every(Number.isFinite)).toBe(true);
    }
    // Asleep, breathing is all he does.
    expect(pose.moves.length).toBeGreaterThanOrEqual(name === "sleep" ? 1 : 2);
  });

  // The outline, the first shape, holds the feet: none of it may pass the line he stands on.
  it.each(Object.entries(POSES))("%s never puts a foot through the floor", (_, pose) => {
    for (const [outline] of [pose.rest, ...pose.moves.flat()]) {
      expect(Math.max(...outline.filter((_, i) => i % 2))).toBeLessThanOrEqual(FLOOR + 0.5);
    }
  });
});

describe("Ace's eyes", () => {
  // The squint, wherever a pose puts or tips it: the same distances between its points.
  const spans = (eye: number[]) => [2, 6, 12].map((i) => Math.hypot(eye[i] - eye[0], eye[i + 1] - eye[1]));

  it.each(Object.entries(DRAWINGS))("%s squints", (_, drawing) => {
    for (const i of [3, 4]) spans(drawing[i]).forEach((span, k) => expect(span).toBeCloseTo(spans(DRAWINGS.glad[i])[k], 0));
  });
});

describe("Ace's tongue", () => {
  it.each(Object.entries(DRAWINGS))("%s shows it only when laughing", (name, drawing) => {
    const points = new Set(drawing[6].filter((_, i) => !(i % 2)).map((x, i) => `${x} ${drawing[6][2 * i + 1]}`));
    expect(points.size > 1).toBe(name === "won");
  });
});
