import { COORDINATES_PER_COMMAND, DRAWINGS, SHAPES } from "./drawing";
import { POSES, type Frame } from "./poses";

export type AcePose = "neutral" | "won" | "lost" | "worry" | "glad" | "think" | "wait" | "around" | keyof typeof POSES;
interface Move { x?: number; y?: number; r?: number; ease?: (t: number) => number }

const inOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const out = (t: number) => 1 - (1 - t) * (1 - t);
const into = (t: number) => t * t;
const linear = (t: number) => t;

/** A drawing squashed or stretched about the feet. */
const squash = (name: string, height: number, width: number): Frame =>
  DRAWINGS[name].map((shape) => shape.map((value, i) => (i % 2 ? 378 - (378 - value) * height : 195 + (value - 195) * width)));

const ALL: Record<string, Frame> = {
  ...DRAWINGS,
  crouch: squash("neutral", 0.84, 1.09),
  tall: squash("neutral", 1.07, 0.95),
  land: squash("won", 0.88, 1.06),
  dip: squash("lost", 0.93, 1.04),
  ...Object.fromEntries(Object.entries(POSES).map(([name, pose]) => [name, pose.rest])),
};

/** The same face with the two eyes moved. */
const look = (frame: Frame, dx: number, dy: number): Frame =>
  frame.map((shape, i) => (i === 3 || i === 4 ? shape.map((value, k) => value + (k % 2 ? dy : dx)) : shape));

ALL.wait = look(DRAWINGS.neutral, 7, -5);

/** The same face with the two eyes closed. */
const blink = (frame: Frame) => frame.map((shape, i) => {
  if (i !== 3 && i !== 4) return shape;
  let middle = 0;
  for (let k = 1; k < shape.length; k += 2) middle += shape[k];
  middle /= shape.length / 2;
  return shape.map((value, k) => (k % 2 ? middle + (value - middle) * 0.12 : value));
});

ALL.around = DRAWINGS.neutral;

/** A happy eye has all four of its corners low down; an oval one has them all round. */
const arched = (eye: number[]) => {
  const all = eye.filter((_, k) => k % 2), corners = all.filter((_, k) => k % 3 === 0);
  return Math.max(...corners) - Math.min(...corners) < (Math.max(...all) - Math.min(...all)) / 2;
};

/** `v` of the way from one drawing to another. Oval and happy eyes cannot blend, so he shuts one and opens the other. */
export const between = (from: Frame, frame: Frame, v: number): Frame => from.map((shape, i) => {
  let a = shape, b = frame[i], u = v;
  if ((i === 3 || i === 4) && arched(a) !== arched(b)) {
    [a, b, u] = v < 0.5 ? [a, blink(from)[i], 2 * v] : [blink(frame)[i], b, 2 * v - 1];
  }
  return a.map((value, k) => value + (b[k] - value) * u);
});

const pathData = (commands: string, values: number[]) => {
  let i = 0, path = "";
  for (const command of commands) {
    path += command;
    for (let k = 0; k < COORDINATES_PER_COMMAND[command]; k++) path += (k ? " " : "") + +values[i++].toFixed(1);
  }
  return path;
};

/** One pose as path data, for drawing outside the page. */
export const acePaths = (pose: AcePose) => ALL[pose].map((shape, i) => pathData(SHAPES[i], shape));

/** Draws into an empty `<svg>` and moves it. `visible` pauses the blinking when off screen. */
export function createAce(svg: SVGSVGElement, pose: AcePose, visible: () => boolean) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  svg.innerHTML = `<g>${SHAPES.map((_, i) => `<path fill="var(${i === 0 || i === 5 ? "--ace-body" : "--ace-face"})"${i === 1 ? ' fill-rule="evenodd"' : ""}/>`).join("")}</g>`;
  const group = svg.firstElementChild!;
  const paths = [...group.children];
  let current = ALL[pose].map((shape) => [...shape]);
  let x = 0, y = 0, r = 0, job = 0;
  let resting: AcePose = pose;

  const draw = () => {
    paths.forEach((path, i) => path.setAttribute("d", pathData(SHAPES[i], current[i])));
    group.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(2)} 195 378)`);
  };
  // Every motion belongs to a job; starting another one abandons it.
  const begin = () => ++job;
  const alive = (mine: number) => mine === job && svg.isConnected;
  const to = (target: string | Frame, ms: number, move: Move = {}) => new Promise<void>((done) => {
    const mine = job;
    const from = current.map((shape) => [...shape]);
    const frame = typeof target === "string" ? ALL[target] : target;
    const start = [x, y, r];
    const end = [move.x ?? x, move.y ?? y, move.r ?? r];
    const ease = move.ease ?? inOut;
    let began = 0;
    const step = (now: number) => {
      if (!alive(mine)) return;
      began ||= now;
      const t = Math.min(1, (now - began) / ms), v = ease(t);
      current = between(from, frame, v);
      [x, y, r] = start.map((value, i) => value + (end[i] - value) * v);
      draw();
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  const wait = (ms: number) => new Promise<void>((done) => {
    const mine = job;
    window.setTimeout(() => { if (alive(mine)) done(); }, ms);
  });
  const set = (name: AcePose) => {
    begin();
    resting = name;
    current = ALL[name].map((shape) => [...shape]);
    x = y = r = 0;
    draw();
  };
  const wink = async () => {
    const open = current.map((shape) => [...shape]);
    await to(blink(open), 70);
    await to(open, 110);
  };
  // What he does now and then while idle: each moves a few pixels and ends where it began.
  const side = () => (Math.random() < 0.5 ? -1 : 1);
  const small: Record<string, () => Promise<void>> = {
    blink: wink,
    lean: async () => {
      await to(current, 450, { r: 1.5 * side() });
      await wait(500);
      await to(current, 450, { r: 0 });
    },
    glance: async () => {
      const ahead = current;
      await to(look(ahead, 12 * side(), 0), 180);
      await wait(800);
      await to(ahead, 180);
    },
    hop: async () => {
      await to(current, 150, { y: -8, ease: out });
      await to(current, 150, { y: 0, ease: into });
    },
  };
  const peek = (dx: number) => async () => {
    await to(look(ALL.around, dx, 0), 220);
    await wait(500);
  };
  /** Looking about while something loads: one side, then the other. */
  const around = { left: peek(-14), right: peek(14) };
  /** A blink, a glance, or one of the pose's own moves. None of them lifts him off what he rests on. */
  const posed = (name: keyof typeof POSES): Record<string, () => Promise<void>> => ({
    blink: wink,
    glance: small.glance,
    ...Object.fromEntries(POSES[name].moves.map((steps, i) => [i, async () => {
      for (const step of steps) await to(step, 320);
      await wait(300);
      await to(name, 420);
    }])),
  });
  /** Still, then one small thing every 4 to 8 seconds, never the same twice in a row. */
  const idle = async () => {
    // Asleep, he only breathes.
    while (resting === "sleep") {
      if (!visible()) await wait(1000);
      else {
        await to(POSES.sleep.moves[0][0], 1900);
        await to("sleep", 2300);
      }
    }
    let last = "";
    for (;;) {
      await wait(resting === "around" ? 250 : 4000 + Math.random() * 4000);
      if (!visible()) continue;
      const moves: typeof small = resting === "around" ? around : resting in POSES ? posed(resting as keyof typeof POSES) : small;
      const names = Object.keys(moves).filter((name) => name !== last);
      last = names[Math.floor(Math.random() * names.length)];
      await moves[last]();
    }
  };
  const hop = async (name: string, height: number, up = 230) => {
    await to(name, up, { y: -height, ease: out });
    await to(name, up * 0.85, { y: 0, ease: into });
  };
  draw();

  const motions = {
    set,
    idle,
    go: async (name: AcePose, ms = 260) => { begin(); resting = name; await to(name, ms, { x: 0, y: 0, r: 0 }); void idle(); },
    win: async () => {
      begin();
      await to("crouch", 190); await to("tall", 90); await hop("won", 74, 250); await to("land", 80);
      await hop("won", 34, 170); await to("land", 70); await to("won", 160);
      void idle();
    },
    lose: async () => { begin(); await wait(420); await wink(); await wait(160); await to("dip", 620); await to("lost", 260); void idle(); },
    // Out of sight until `ready`, then in, a look up at the headline and two blinks.
    arrive: async (walking: boolean, ready: Promise<unknown>) => {
      const mine = begin();
      y = 400;
      draw();
      await ready;
      if (!alive(mine)) return;
      await wait(250);
      if (walking) {
        const distance = 620, steps = 10;
        x = distance;
        y = 0;
        draw();
        for (let i = 0; i < steps; i++) {
          await to(i % 2 ? "stepL" : "stepR", 150, { x: distance * (1 - (i + 1) / steps), r: i % 2 ? 2.5 : -2.5, y: -3, ease: linear });
        }
        await to("crouch", 110, { x: 0, y: 0, r: 0 });
        await to("neutral", 170);
      } else {
        await to("neutral", 340, { y: -30, ease: out });
        await to("neutral", 160, { y: 0 });
      }
      await to(look(ALL.neutral, -14, -6), 200);
      await wait(650);
      await to("neutral", 180);
      for (let i = 0; i < 2; i++) {
        await wait(180);
        await wink();
      }
      void idle();
    },
    think: async () => {
      begin();
      await to("think", 160);
      for (;;) {
        await wait(120); await to("tap", 90); await to("think", 90); await to("tap", 90); await to("think", 90);
        await wait(100); await to("ponder", 80); await wait(170); await to("think", 90);
      }
    },
    done: async () => { begin(); await to("crouch", 90, { r: 0 }); await hop("glad", 26, 120); await to("glad", 60); void idle(); },
    jump: async () => {
      begin();
      x = r = 0;
      await to("crouch", 130, { y: 0 }); await hop("won", 60, 220); await to("land", 80); await to("won", 120);
      await wait(500); await to("neutral", 220);
      void idle();
    },
    stop: () => { begin(); },
  };
  if (!reduced) return motions;
  // Completely still: every motion becomes its final drawing.
  const still = (name: AcePose) => async () => set(name);
  return {
    set, stop: motions.stop, go: async (name: AcePose) => set(name), idle: async () => {},
    win: still("won"), lose: still("lost"), arrive: still("neutral"), think: still("think"), done: still("glad"), jump: async () => {},
  };
}
