import { HERO_DEMO_INITIAL_CHIPS } from "@/lib/settlement-example";

/** One scripted step: the chips typed so far and how much of the result is revealed. */
export interface HeroDemoFrame {
  chips: Record<string, string>;
  counting: boolean;
  payments: number;
  ms: number;
}

function buildScript(): HeroDemoFrame[] {
  // Sam is first counted $5 short of the finished value.
  const counted = { ...HERO_DEMO_INITIAL_CHIPS, sam: "25" };
  let chips: Record<string, string> = { alex: "", morgan: "", sam: "", jordan: "" };
  const frames: HeroDemoFrame[] = [{ chips, counting: true, payments: 0, ms: 800 }];
  for (const [id, value] of Object.entries(counted)) {
    for (let length = 1; length <= value.length; length += 1) {
      chips = { ...chips, [id]: value.slice(0, length) };
      frames.push({ chips, counting: true, payments: 0, ms: 300 });
    }
  }
  const finished = HERO_DEMO_INITIAL_CHIPS;
  frames.push(
    { chips, counting: false, payments: 0, ms: 2000 },
    { chips: finished, counting: false, payments: 0, ms: 900 },
    { chips: finished, counting: false, payments: 1, ms: 700 },
    { chips: finished, counting: false, payments: 2, ms: 4000 },
  );
  return frames;
}

export const HERO_DEMO_SCRIPT: readonly HeroDemoFrame[] = buildScript();

export interface HeroDemoView {
  chips: Record<string, string>;
  /** The scripted step on screen, or null for the finished, editable example. */
  frame: HeroDemoFrame | null;
  paused: boolean;
  canPause: boolean;
}

export const HERO_DEMO_FINISHED: HeroDemoView = {
  chips: HERO_DEMO_INITIAL_CHIPS,
  frame: null,
  paused: false,
  canPause: false,
};

/** Plays the script into the example's chips until the visitor takes over. */
export function createHeroDemoPlayback() {
  let view = HERO_DEMO_FINISHED;
  let environment = { reducedMotion: true, inView: false, hidden: false };
  let takenOver = false;
  let index = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function update(next: Partial<HeroDemoView>) {
    view = { ...view, ...next };
    listeners.forEach((listener) => listener());
  }

  function show(next: number) {
    index = next;
    const frame = HERO_DEMO_SCRIPT[index];
    update({ chips: frame.chips, frame });
  }

  function schedule() {
    clearTimeout(timer);
    const { reducedMotion, inView, hidden } = environment;
    if (takenOver || view.paused || reducedMotion || !inView || hidden) return;
    if (!view.frame) show(0);
    timer = setTimeout(() => {
      show((index + 1) % HERO_DEMO_SCRIPT.length);
      schedule();
    }, HERO_DEMO_SCRIPT[index].ms);
  }

  function takeOver() {
    if (takenOver) return;
    takenOver = true;
    clearTimeout(timer);
    update(HERO_DEMO_FINISHED);
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getView: () => view,
    setEnvironment(next: Partial<typeof environment>) {
      environment = { ...environment, ...next };
      if (!takenOver) {
        if (environment.reducedMotion) update(HERO_DEMO_FINISHED);
        else update({ canPause: true });
      }
      schedule();
    },
    takeOver,
    togglePause() {
      update({ paused: !view.paused });
      schedule();
    },
    edit(id: string, value: string) {
      takeOver();
      update({ chips: { ...view.chips, [id]: value } });
    },
    reset() {
      update({ chips: HERO_DEMO_INITIAL_CHIPS });
    },
  };
}
