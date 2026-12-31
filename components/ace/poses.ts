/** Whole-body poses built from the standing drawing: the card is warped with its face, and each leg is placed. */
import { DRAWINGS } from "./drawing";

export type Frame = number[][];
type Point = [number, number];

interface Leg {
  ankle: Point;
  /** Turn of the foot in degrees, clockwise. */
  turn?: number;
  /** How far the knee stands off the straight line from hip to ankle. */
  knee?: Point;
  /** Which way the toes point. A leg's own side unless said. */
  toes?: "left" | "right";
}

interface Body {
  /** Turn of the card in degrees, clockwise, about the middle of its lower edge. */
  tilt?: number;
  /** How far the top of the card curls sideways. */
  bend?: number;
  /** Height of the card, less than 1 as it tips forward. */
  height?: number;
  move?: Point;
  /** How far the face slides down the card. */
  face?: number;
  left: Leg;
  right: Leg;
}

const [outline, ...features] = DRAWINGS.neutral;
const points = (values: number[]) => Array.from({ length: values.length / 2 }, (_, i): Point => [values[2 * i], values[2 * i + 1]]);
const standing = points(outline);
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The two feet of the standing drawing, in the order the outline runs, about their ankles. */
const feet = {
  right: standing.slice(14, 29).map(([x, y]): Point => [x - 241, y - 330]),
  left: standing.slice(38, 53).map(([x, y]): Point => [x - 165.5, y - 330]),
};

function frame({ tilt = 0, bend = 0, height = 1, move = [0, 0], face = 0, left, right }: Body): Frame {
  const sin = Math.sin((tilt * Math.PI) / 180), cos = Math.cos((tilt * Math.PI) / 180);
  const card = ([x, y]: Point): Point => {
    const up = (290 - y) / 280;
    const dx = x - 188 + bend * up * up, dy = (y - 290) * height;
    return [188 + dx * cos - dy * sin + move[0], 290 + dx * sin + dy * cos + move[1]];
  };
  const body = standing.map(card);
  const leg = ({ ankle, turn = 0, knee = [0, 0], toes }: Leg, side: "left" | "right") => {
    const s = Math.sin((turn * Math.PI) / 180), c = Math.cos((turn * Math.PI) / 180);
    const foot = feet[toes ?? side].map(([x, y]): Point => [ankle[0] + x * c - y * s, ankle[1] + x * s + y * c]);
    const join = (a: Point, b: Point): Point => [mid(a, b)[0] + 2 * knee[0], mid(a, b)[1] + 2 * knee[1]];
    return { foot, join };
  };
  const r = leg(right, "right"), l = leg(left, "left");
  body.splice(13, 17, r.join(body[12], r.foot[0]), ...r.foot, r.join(r.foot[14], body[30]));
  body.splice(37, 17, l.join(body[36], l.foot[0]), ...l.foot, l.join(l.foot[14], body[54]));
  return [body.flat(), ...features.map((shape, i) => points(shape)
    .flatMap(([x, y]) => card([x, y + (i < 4 ? face : 0)])))];
}

/** A pose at rest, and the small things he does in it. Each plays its drawings in turn, then returns to rest. */
export interface Pose {
  rest: Frame;
  moves: Frame[][];
}

function pose(rest: Body, ...moves: Partial<Body>[][]): Pose {
  return { rest: frame(rest), moves: moves.map((steps) => steps.map((step) => frame({ ...rest, ...step }))) };
}

/** On an edge at the height of the card's lower side: one leg hangs, the other swings out. */
const sit: Body = {
  tilt: -6, bend: -12,
  left: { ankle: [150, 340], turn: -30, knee: [-6, -4] },
  right: { ankle: [272, 336], turn: -6, knee: [4, -8] },
};

/** Weight on his left leg, the right one bent with its toe down. */
const lean: Body = {
  tilt: 9, bend: 18, move: [8, 0],
  left: { ankle: [158, 330], knee: [-6, 0] },
  right: { ankle: [262, 316], turn: 40, knee: [14, 0] },
};

/** Mid-step, going right. */
const stroll: Body = {
  tilt: 6, bend: -8, move: [0, -4],
  left: { ankle: [128, 314], turn: 32, knee: [6, 6], toes: "right" },
  right: { ankle: [270, 328], turn: -14, knee: [8, -4] },
};

export const POSES = {
  sit: pose(sit,
    // A swing of the free leg, a look down past the edge, a shift on his seat.
    [{ right: { ...sit.right, ankle: [284, 326], turn: -18 } }, { right: { ...sit.right, ankle: [262, 342], turn: 6 } }],
    [{ face: 30, height: 0.94 }],
    [{ tilt: -2, bend: -4 }]),
  lean: pose(lean,
    [{ tilt: 5, bend: 10 }],
    [{ right: { ...lean.right, turn: 18, ankle: [264, 306] } }, { right: lean.right }]),
  stroll: pose(stroll,
    [{ tilt: 2, bend: -2 }],
    [{ right: { ...stroll.right, turn: -30, ankle: [270, 322] } }]),
} satisfies Record<string, Pose>;
