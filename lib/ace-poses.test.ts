import { describe, expect, it } from "vitest";
import { DRAWINGS } from "@/components/ace/drawing";
import { POSES } from "@/components/ace/poses";

const shape = (frame: number[][]) => frame.map((values) => values.length);

describe("Ace's poses", () => {
  // He moves from one drawing to another number by number, so all must be built alike.
  it.each(Object.entries(POSES))("%s can be reached from the standing drawing", (_, pose) => {
    for (const frame of [pose.rest, ...pose.moves.flat()]) {
      expect(shape(frame)).toEqual(shape(DRAWINGS.neutral));
      expect(frame.flat().every(Number.isFinite)).toBe(true);
    }
    expect(pose.moves.length).toBeGreaterThanOrEqual(2);
  });
});
