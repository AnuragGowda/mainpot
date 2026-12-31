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
