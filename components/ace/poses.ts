/** Whole-body poses built from the standing drawing: the card is warped with its face, and each leg is placed. */
import { DRAWINGS } from "./drawing";

export type Frame = number[][];
type Point = [number, number];

interface Leg {
  /** Where the ankle is across, and how high the foot's lowest point is off the floor. */
  x: number;
  lift?: number;
  /** Turn of the foot in degrees, clockwise. */
  turn?: number;
  /** Which way the toes point. A leg's own side unless said. */
  toes?: "left" | "right";
}

interface Body {
  /** Turn of the card in degrees, clockwise, about the middle of its lower edge. */
  tilt?: number;
  /** How far the top of the card curls sideways. */
  bend?: number;
  move?: Point;
  left: Leg;
  right: Leg;
  /** Another face than the standing one. */
  face?: number[][];
}

/** The line he stands on, at the foot of the drawing. */
export const FLOOR = 378;

const [outline, ...features] = DRAWINGS.neutral;
const points = (values: number[]) => Array.from({ length: values.length / 2 }, (_, i): Point => [values[2 * i], values[2 * i + 1]]);
const standing = points(outline);
const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The two feet of the standing drawing, in the order the outline runs, about their ankles. */
const feet = {
  right: standing.slice(14, 29).map(([x, y]): Point => [x - 241, y - 330]),
  left: standing.slice(38, 53).map(([x, y]): Point => [x - 165.5, y - 330]),
};

function frame({ tilt = 0, bend = 0, move = [0, 0], left, right, face = features }: Body): Frame {
  const sin = Math.sin((tilt * Math.PI) / 180), cos = Math.cos((tilt * Math.PI) / 180);
  const card = ([x, y]: Point): Point => {
    const up = (290 - y) / 280;
    const dx = x - 188 + bend * up * up, dy = y - 290;
    return [188 + dx * cos - dy * sin + move[0], 290 + dx * sin + dy * cos + move[1]];
  };
  const body = standing.map(card);
  const leg = ({ x: across, lift = 0, turn = 0, toes }: Leg, side: "left" | "right") => {
    const s = Math.sin((turn * Math.PI) / 180), c = Math.cos((turn * Math.PI) / 180);
    const turned = feet[toes ?? side].map(([x, y]): Point => [x * c - y * s, x * s + y * c]);
    // Placed by its lowest point, so no turn can put a foot through the floor.
    const down = FLOOR - lift - Math.max(...turned.map(([, y]) => y));
    return turned.map(([x, y]): Point => [across + x, down + y]);
  };
  const r = leg(right, "right"), l = leg(left, "left");
  body.splice(13, 17, mid(body[12], r[0]), ...r, mid(r[14], body[30]));
  body.splice(37, 17, mid(body[36], l[0]), ...l, mid(l[14], body[54]));
  return [body.flat(), ...face.map((shape) => points(shape).flatMap(card))];
}

/** A pose at rest, and the small things he does in it. Each plays its drawings in turn, then returns to rest. */
export interface Pose {
  rest: Frame;
  moves: Frame[][];
}

function pose(rest: Body, ...moves: Partial<Body>[][]): Pose {
  return { rest: frame(rest), moves: moves.map((steps) => steps.map((step) => frame({ ...rest, ...step }))) };
}

/** His weight on his left leg, the card tipped that way and the other leg straight beside it. */
const lean: Body = {
  tilt: -7, bend: -14, move: [-6, 0],
  left: { x: 166 },
  right: { x: 242 },
};

/** Mid-step, going right: the back heel raised, the front toe up. */
const stroll: Body = {
  tilt: 5, bend: -6, move: [0, -4],
  left: { x: 150, turn: 14, toes: "right" },
  right: { x: 260, turn: -10 },
};

/** The nose as it is, with a small flat mouth where the smile's eight curves run. */
const flatMouth = [
  ...features[1].slice(0, 20),
  ...[203.6, 189.4, 204.2, 197, 204.6, 201, 208, 201, 212, 201, 216, 201, 223, 201, 223, 212, 216, 212, 209, 212, 202, 212, 196, 212,
    190, 212, 183, 212, 176, 212, 169, 212, 169, 201, 176, 201, 180, 201, 184, 201, 187.6, 201, 188.6, 197, 189.4, 189, 188.9, 179.7],
  ...features[1].slice(68),
];

/** The glad eyes turned over, so they close without smiling. */
function shut(eye: number[]) {
  const heights = eye.filter((_, i) => i % 2);
  const middle = (Math.min(...heights) + Math.max(...heights)) / 2;
  return eye.map((value, i) => (i % 2 ? middle - (value - middle) * 0.45 : value));
}

/** Settled a little low with the card tipped, eyes shut and the mouth small and flat. */
const sleep: Body = {
  tilt: 6, bend: 8, move: [0, 14],
  left: { x: 165.5 },
  right: { x: 241 },
  face: [features[0], flatMouth, shut(DRAWINGS.glad[3]), shut(DRAWINGS.glad[4]), features[4]],
};

export const POSES = {
  // His one move is the breath in.
  sleep: pose(sleep, [{ move: [0, 5] }]),
  lean: pose(lean,
    [{ tilt: -3, bend: -6 }],
    [{ right: { ...lean.right, lift: 14, turn: -6 } }, { right: lean.right }]),
  stroll: pose(stroll,
    [{ tilt: 1, bend: 0 }],
    [{ right: { ...stroll.right, turn: -22 } }]),
} satisfies Record<string, Pose>;
