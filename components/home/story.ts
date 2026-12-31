/** The Without/With Mainpot example on the homepage: chips on a canvas, then a try-it ledger. */

import type { AcePose, createAce } from "../ace/animate";

const NAMES = ["Alex", "Maya", "Sam", "Jordan"];
const BOUGHT = [80, 40, 40, 80];
const FINAL = [40, 90, 50, 60];
const HOST = 2;
const R = 17, RY = 9.5, TH = 4.6;
const CHIP = "#fffaf6", SIDE = "#e3d6e8", MARK = "#8a4ba1";
const HEIGHT = 528;

interface Tween {
  t0: number; dur: number; x0: number; y0: number; z0: number; a0: number;
  p: { x: number; y: number; z: number };
  arc: number; spin: number; f: number; s?: number;
}
interface Chip {
  x: number; y: number; z: number; a: number; jx: number;
  seat: number; k: number; f: number; al: number; s: number;
  tw?: Tween | null; out?: number;
}
type Step = [number, () => void];

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const show = (element: Element, visible = true) => element.classList.toggle("off", !visible);

/** Runs the story inside `root`; returns the cleanup. */
export function startStory(root: HTMLElement): () => void {
  const one = <T extends Element = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const stage = one(".st"), canvas = one<HTMLCanvasElement>("canvas"), mid = one(".mid"), caption = one(".cap");
  const control = one<HTMLButtonElement>(".ctl"), qr = one(".qr"), request = one(".req"), end = one(".end");
  const clockFace = one(".clk"), tryRows = one(".try"), tryLead = one(".try p"), payList = one(".pays");
  const tabs = [...root.querySelectorAll<HTMLButtonElement>(".tabs button")];
  const how = [...root.querySelectorAll<HTMLButtonElement>(".how button")];
  // Without a canvas the text, controls and payments still work.
  const context = canvas.getContext("2d");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const peeker = one(".pk"), peekSvg = one<SVGSVGElement>(".pk svg");
  let ace: ReturnType<typeof createAce> | null = null, acePose: AcePose = "neutral", stopped = false;
  void import("../ace/animate").then(({ createAce }) => {
    if (stopped) return;
    ace = createAce(peekSvg, acePose, () => !offScreen && !document.hidden);
    void ace.idle();
  });
  /** The card looks over the table's edge, or ducks when given no pose. */
  function peek(pose?: AcePose) {
    const up = !peeker.classList.contains("no");
    peeker.classList.toggle("no", !pose);
    if (!pose) return;
    acePose = pose;
    if (!ace) return;
    if (pose === "glad") void ace.done();
    else if (up) void ace.go(pose);
    else {
      ace.set(pose);
      void ace.idle();
    }
  }

  let width = 390, chips: Chip[] = [], queue: Step[] = [], time = 0, base = 0, captionText = "";
  // Nothing moves until the observer has seen enough of the card.
  let paused = false, offScreen = typeof IntersectionObserver !== "undefined", mode: "play" | "done" = "play", bank = false, values = [...FINAL];
  let clock: { from: number; to: number; t0: number; dur: number; now: number } | null = null;
  let seed = 7;
  let frame = 0, last = performance.now();
  // Frames run only while the story is moving, so an idle page can sleep.
  function run() {
    if (frame || paused || offScreen || mode !== "play") return;
    frame = window.requestAnimationFrame((now) => {
      frame = 0;
      // Paused or scrolled away since it was asked for.
      if (paused || offScreen) return;
      tick(Math.min(50, Math.max(0, now - last)));
      last = now;
      run();
    });
  }
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wide = () => width > 600;
  const seatX = (i: number) => (wide() ? (i % 2 ? width - 90 : 90) : i % 2 ? width - 48 : 48);
  const seatY = (i: number) => (i < 2 ? 236 : 376);

  const seats = NAMES.map((name, i) => {
    const element = document.createElement("div");
    element.className = `seat t off${i % 2 ? " rt" : ""}`;
    element.innerHTML = `<b>${name}${i === HOST ? "<em>Host</em>" : ""}</b><span class="v t off"></span>`;
    const bubble = document.createElement("div");
    bubble.className = `say t off${i % 2 ? " rt" : ""}${i > 1 ? " lo" : ""}`;
    stage.append(element, bubble);
    const row = document.createElement("div");
    row.className = "tr";
    row.innerHTML = `<span>${name}${i === HOST ? "<em>Host</em>" : ""}</span><button type="button" aria-label="${name}, $5 less"><i>−</i></button><b></b><button type="button" aria-label="${name}, $5 more"><i>+</i></button>`;
    const [less, more] = row.querySelectorAll("button");
    less.onclick = () => nudge(i, -5);
    more.onclick = () => nudge(i, 5);
    tryRows.append(row);
    return { element, bubble, row, value: element.querySelector<HTMLElement>(".v")!, result: row.querySelector("b")! };
  });

  function size() {
    width = stage.clientWidth || width;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = width * ratio;
    canvas.height = HEIGHT * ratio;
    context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    seats.forEach((seat, i) => {
      seat.element.style.left = `${wide() ? (i % 2 ? width - 203 : 73) : i % 2 ? width - 161 : 31}px`;
      seat.element.style.top = `${i < 2 ? 146 : 436}px`;
      seat.value.style.top = `${i < 2 ? 105 : -47}px`;
    });
    chips.forEach((chip) => {
      if (chip.seat >= 0 && !chip.tw) Object.assign(chip, spot(chip.seat, chip.k, chip));
    });
  }

  const spot = (seat: number, k: number, chip: Chip) =>
    ({ x: seatX(seat) + (seat % 2 ? -1 : 1) * Math.floor(k / 8) * 37 + chip.jx, y: seatY(seat), z: (k % 8) * TH });

  function addChip() {
    const chip: Chip = { x: 0, y: 0, z: 0, a: random() * 6.28, jx: (random() - 0.5) * 1.4, seat: -2, k: 0, f: 0, al: 1, s: 1 };
    chips.push(chip);
    return chip;
  }

  function move(chip: Chip, seat: number, { delay = 0, dur = 520, arc = 70, spin = 2, from }: {
    delay?: number; dur?: number; arc?: number; spin?: number; from?: { x: number; y: number; z: number };
  } = {}) {
    chip.seat = seat;
    chip.k = chips.filter((other) => other !== chip && other.seat === seat).length;
    const target = spot(seat, chip.k, chip);
    if (from) Object.assign(chip, from);
    chip.tw = { t0: time + delay, dur, x0: chip.x, y0: chip.y, z0: chip.z, a0: chip.a, p: target, arc, spin, f: from ? 1 : 0 };
  }

  const at = (ms: number, run: () => void) => queue.push([base + ms, run]);

  function draw(ctx: CanvasRenderingContext2D, chip: Chip) {
    const radius = R * chip.s, ry = RY * chip.s + (radius - RY * chip.s) * chip.f;
    const thick = TH * chip.s * (1 - chip.f) + 2.5 * chip.f;
    const x = chip.x, y = chip.y - chip.z - chip.f * radius * 0.9;
    const point = (angle: number) => [x + Math.cos(angle) * radius, y + Math.sin(angle) * ry];
    ctx.globalAlpha = chip.al;
    ctx.fillStyle = SIDE;
    ctx.beginPath();
    ctx.ellipse(x, y + thick, radius, ry, 0, 0, Math.PI);
    ctx.lineTo(x - radius, y);
    ctx.ellipse(x, y, radius, ry, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = MARK;
    for (let i = 0; i < 6; i++) {
      const a = chip.a + (i * Math.PI) / 3;
      if (Math.sin(a) <= 0.05) continue;
      const [p, q] = point(a - 0.2), [r, s] = point(a + 0.2);
      ctx.beginPath();
      ctx.moveTo(p, q);
      ctx.lineTo(r, s);
      ctx.lineTo(r, s + thick);
      ctx.lineTo(p, q + thick);
      ctx.fill();
    }
    ctx.fillStyle = CHIP;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, ry, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = MARK;
    for (let i = 0; i < 6; i++) {
      const a = chip.a + (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.ellipse(x, y, radius, ry, 0, a - 0.2, a + 0.2);
      ctx.ellipse(x, y, radius * 0.72, ry * 0.72, 0, a + 0.2, a - 0.2, true);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(50,20,62,.55)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, ry, 0, 0, 7);
    ctx.stroke();
    ctx.fillStyle = MARK;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 0.54, ry * 0.54, 0, 0, 7);
    ctx.fill();
    ctx.fillStyle = CHIP;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 0.43, ry * 0.43, 0, 0, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function render() {
    if (!context) return;
    context.clearRect(0, 0, width, HEIGHT);
    const stacks = new Map<number, number>();
    for (const chip of chips) {
      if (chip.al <= 0) continue;
      if (chip.tw) {
        context.fillStyle = "rgba(20,4,28,.2)";
        context.beginPath();
        context.ellipse(chip.x + chip.z * 0.16, chip.y + TH + 1, R * 0.95 * chip.s, RY * 0.9 * chip.s, 0, 0, 7);
        context.fill();
      } else if (chip.seat > -1) {
        const stack = chip.seat * 10 + Math.floor(chip.k / 8);
        stacks.set(stack, Math.max(stacks.get(stack) ?? 0, (chip.k % 8) + 1));
      }
    }
    for (const [stack, height] of stacks) {
      const seat = Math.floor(stack / 10), count = Math.min(9, height);
      const x = seatX(seat) + (seat % 2 ? -1 : 1) * (stack % 10) * 37;
      context.fillStyle = "rgba(20,4,28,.32)";
      context.beginPath();
      context.ellipse(x + count * 0.5 + 2, seatY(seat) + TH + 1, R + count * 0.55, RY + 1, 0, 0, 7);
      context.fill();
    }
    [...chips].sort((a, b) => a.y - b.y || a.z - b.z).forEach((chip) => { if (chip.al > 0) draw(context, chip); });
  }

  function update() {
    for (const chip of chips) {
      const tween = chip.tw;
      if (!tween) continue;
      const t = (time - tween.t0) / tween.dur;
      if (t < 0) {
        if (tween.f) chip.al = 0;
        continue;
      }
      chip.al = tween.f ? Math.min(1, t * 4) : 1;
      if (t >= 1) {
        Object.assign(chip, { x: tween.p.x, y: tween.p.y, z: tween.p.z, f: 0, s: tween.s ?? chip.s, al: 1, a: tween.a0 + tween.spin, tw: null });
        continue;
      }
      const e = easeOut(t);
      chip.x = tween.x0 + (tween.p.x - tween.x0) * e;
      chip.y = tween.y0 + (tween.p.y - tween.y0) * e;
      chip.z = tween.z0 + (tween.p.z - tween.z0) * e + Math.sin(Math.PI * e) * tween.arc;
      chip.a = tween.a0 + tween.spin * e;
      if (tween.s) chip.s = 1 + (tween.s - 1) * e;
    }
  }

  function tick(ms: number) {
    time += ms;
    while (queue.length && queue[0][0] <= time) queue.shift()![1]();
    update();
    if (clock) {
      const t = clock.dur ? Math.min(1, (time - clock.t0) / clock.dur) : 1;
      clock.now = clock.from + (clock.to - clock.from) * t;
      const minutes = Math.round(clock.now) % 1440, hour = Math.floor(minutes / 60);
      clockFace.textContent = `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")}${hour < 12 ? " AM" : " PM"}`;
    }
    for (const chip of chips) if (chip.out) chip.al = Math.max(0, 1 - (time - chip.out) / 350);
    render();
  }

  const setClock = (to: number, dur = 0, from?: number) => {
    const start = from ?? clock?.now ?? to;
    clock = { from: start, to, t0: time, dur, now: start };
    show(clockFace);
  };
  const say = (text: string) => {
    if (text === captionText) return;
    captionText = text;
    show(caption, false);
    caption.textContent = text;
    void caption.offsetWidth;
    show(caption);
  };
  const middle = (amount: string, label: string, gap = false) => {
    mid.classList.toggle("gap", gap);
    mid.querySelector("strong")!.textContent = amount;
    mid.querySelector("span")!.textContent = label;
    show(mid);
  };
  const talk = (i: number, text: string) => {
    const bubble = seats[i].bubble, inset = `${wide() ? 64 : 22}px`;
    bubble.textContent = text;
    bubble.style.left = i % 2 ? "auto" : inset;
    bubble.style.right = i % 2 ? inset : "auto";
    bubble.style.top = `${i < 2 ? 100 : 466}px`;
    show(bubble);
  };
  const hush = () => seats.forEach((seat) => show(seat.bubble, false));
  const pass = (a: number, b: number, count: number, delay = 0) => chips.filter((chip) => chip.seat === a)
    .sort((x, y) => y.k - x.k).slice(0, count)
    .forEach((chip, k) => move(chip, b, { delay: delay + k * 70, dur: 460, arc: 9, spin: b % 2 ? 3 : -3 }));
  const buyIn = (seat: number) => {
    for (let k = 0; k < 8; k++) {
      const chip = addChip();
      move(chip, seat, { delay: k * 45, dur: 260, arc: 0, spin: 0.6, from: { x: seatX(seat) + chip.jx, y: seatY(seat), z: k * TH + 26 } });
    }
  };
  const rebuy = (to: number) => {
    for (let k = 0; k < 8; k++) {
      move(addChip(), to, { delay: k * 45, dur: 460, arc: 12, spin: 3, from: { x: seatX(HOST) + 92, y: seatY(HOST), z: 0 } });
    }
  };
  const setValue = (i: number, text: string, fixed = false) => {
    const value = seats[i].value;
    value.textContent = text;
    value.classList.remove("fix");
    show(value);
    if (fixed) {
      void value.offsetWidth;
      value.classList.add("fix");
    }
  };
  const leave = (i: number, paid: number) => {
    show(seats[i].bubble, false);
    setValue(i, `paid $${paid}`);
    seats[i].element.classList.add("gone");
    for (const chip of chips) if (chip.seat === i) Object.assign(chip, { seat: -2, out: time });
  };

  function payments(): [number, number, number][] {
    if (bank) {
      return values.map((value, i): [number, number, number] | null => (i === HOST || value === BOUGHT[i] ? null
        : value < BOUGHT[i] ? [i, HOST, BOUGHT[i] - value] : [HOST, i, value - BOUGHT[i]]))
        .filter((item) => item !== null)
        .sort((a, b) => Number(a[0] === HOST) - Number(b[0] === HOST));
    }
    const nets = values.map((value, i) => [i, value - BOUGHT[i]]);
    const lost = nets.filter(([, net]) => net < 0).sort((a, b) => a[1] - b[1]);
    const won = nets.filter(([, net]) => net > 0).sort((a, b) => b[1] - a[1]);
    const out: [number, number, number][] = [];
    while (lost.length && won.length) {
      const amount = Math.min(-lost[0][1], won[0][1]);
      out.push([lost[0][0], won[0][0], amount]);
      lost[0][1] += amount;
      won[0][1] -= amount;
      if (!lost[0][1]) lost.shift();
      if (!won[0][1]) won.shift();
    }
    return out;
  }

  function settle() {
    const total = values.reduce((a, b) => a + b, 0), gap = 240 - total;
    seats.forEach((seat, i) => { seat.result.textContent = `$${values[i]}`; });
    captionText = "";
    caption.textContent = gap ? `$${Math.abs(gap)} ${gap > 0 ? "missing" : "too much"}. Count again.` : "Everyone knows what to pay.";
    const list = payments();
    payList.innerHTML = gap ? `<p>$240 went in, but the chips add up to $${total}.</p>`
      : list.map(([from, to, amount]) => `<div class="t"><span>${NAMES[from]} pays ${NAMES[to]}</span><span>$${amount}</span></div>`).join("")
        || "<p>Nobody owes anything.</p>";
  }

  // Where a row sits inside the stage, in the canvas's own pixels: CSS `zoom` on the stage scales the boxes.
  const inStage = (i: number) => {
    const box = seats[i].row.getBoundingClientRect(), frame = stage.getBoundingClientRect();
    const scale = frame.width / stage.offsetWidth || 1;
    return { left: (box.left - frame.left) / scale, middle: (box.top - frame.top + box.height / 2) / scale };
  };
  const rowY = (i: number) => inStage(i).middle + 8;
  const rowX = () => inStage(0).left + (width < 345 ? 86 : 96);
  const pileAt = (k: number, perStack: number, y: number) => ({ x: rowX() + Math.floor(k / perStack) * 21, y, z: (k % perStack) * TH * 0.56 });

  function piles() {
    chips = [];
    values.forEach((value, i) => {
      const count = Math.round(value / 5), perStack = Math.max(8, Math.ceil(count / 3)), y = rowY(i);
      for (let k = 0; k < count; k++) Object.assign(addChip(), pileAt(k, perStack, y), { s: 0.56, seat: -1, a: k * 0.9 });
    });
    render();
  }

  function nudge(i: number, by: number) {
    if (mode !== "done") return;
    values[i] = Math.max(0, Math.min(240, values[i] + by));
    settle();
    piles();
  }

  const tab = (k: number) => tabs.forEach((button, i) => button.setAttribute("aria-pressed", String(i === k)));
  const done = () => { mode = "done"; control.textContent = "Replay"; };

  function clear() {
    seats.forEach((seat) => seat.element.classList.remove("go", "gone"));
    queue = [];
    chips = [];
    time = base = 0;
    captionText = "";
    mode = "play";
    paused = false;
    clock = null;
    control.textContent = "Pause";
    stage.classList.remove("fin");
    request.classList.remove("hit");
    [mid, qr, request, end, caption, clockFace].forEach((element) => show(element, false));
    peek();
    hush();
    seats.forEach((seat) => { show(seat.element, false); show(seat.value, false); });
    values = [...FINAL];
    size();
  }

  function finish(slow: boolean) {
    hush();
    peek();
    [mid, qr, request, clockFace].forEach((element) => show(element, false));
    stage.classList.add("fin");
    settle();
    if (!slow) {
      seats.forEach((seat) => show(seat.element, false));
      show(end);
      show(caption);
      piles();
      seats.forEach((seat) => show(seat.row));
      show(tryLead);
      done();
      return;
    }
    // The stacks travel to their own rows, then the payments come in above them.
    const paid = [...payList.querySelectorAll("div")];
    [...paid, ...seats.map((seat) => seat.row), tryLead].forEach((element) => element.classList.add("t", "off"));
    show(end);
    caption.classList.add("off");
    base = time;
    at(160, () => show(caption));
    seats.forEach((seat) => show(seat.element, false));
    [2, 3, 0, 1].forEach((i, order) => {
      const y = rowY(i);
      chips.filter((chip) => chip.seat === i).sort((a, b) => a.k - b.k).forEach((chip, k) => {
        chip.seat = -1;
        chip.tw = { t0: time + 120 + order * 70, dur: 620, x0: chip.x, y0: chip.y, z0: chip.z, a0: chip.a, p: pileAt(k, 8, y), arc: 0, spin: 0.8, f: 0, s: 0.56 };
      });
      at(420 + order * 70, () => show(seats[i].row));
    });
    at(760, () => show(tryLead));
    paid.forEach((element, i) => at(860 + i * 240, () => show(element)));
    at(1900, () => { piles(); done(); });
    queue.sort((a, b) => a[0] - b[0]);
    run();
  }

  const later = (steps: Step[], start: number) => steps.forEach(([delay, run]) => at(start + delay, run));
  const EARLY: Step[] = [[0, () => pass(0, 1, 3)], [480, () => pass(3, 2, 2)], [960, () => pass(2, 3, 1)], [1440, () => pass(0, 1, 5)]];
  const MORE: Step[] = [[0, () => pass(1, 3, 2)], [420, () => pass(3, 2, 4)], [840, () => pass(3, 1, 5)]];
  const LATE: Step[] = [[0, () => pass(2, 3, 3)], [540, () => pass(1, 3, 1)]];

  function without() {
    tab(0);
    at(0, () => { say("Everyone pays Sam to buy in."); seats.forEach((seat) => show(seat.element)); setClock(1210); });
    [0, 1, 3, 2].forEach((seat, j) => at(200 + j * 180, () => buyIn(seat)));
    at(900, () => middle("$160", "paid to Sam"));
    at(2400, () => { say("The night gets busy."); setClock(1535, 6000); });
    later(EARLY, 2400);
    at(4000, () => talk(0, "rebuy, venmoed u"));
    at(4600, () => { rebuy(0); middle("$200", "paid to Sam"); });
    at(5300, hush);
    later(MORE, 5300);
    at(6500, () => talk(3, "same, sent 40"));
    at(7100, () => { rebuy(3); middle("$240", "paid to Sam"); });
    at(7900, hush);
    later(LATE, 7900);
    at(9000, () => say("Everyone texts Sam their count."));
    at(9500, () => talk(0, "40 for me"));
    at(10300, () => { leave(0, 40); say("Sam pays everyone out."); middle("$200", "left with Sam"); });
    at(10600, () => talk(3, "im at 60"));
    at(11400, () => { leave(3, 60); middle("$140", "left with Sam"); });
    at(11700, () => talk(1, "110, gn!!"));
    at(12600, () => { leave(1, 110); middle("$30", "left with Sam"); });
    at(13500, () => { say("Sam’s chips say $50. Only $30 is left."); setValue(2, "$50", true); });
    at(15200, () => { say("Someone miscounted. Who? No idea."); middle("$20 short", "and Sam covers it", true); peek("worry"); });
    at(15900, () => talk(2, "guess it’s on me"));
  }

  const ask = (i: number, start: number) => {
    at(start, () => { request.querySelector("span")!.textContent = `${NAMES[i]} wants to rebuy`; show(mid, false); show(request); });
    at(start + 900, () => request.classList.add("hit"));
    at(start + 1080, () => { request.classList.remove("hit"); show(request, false); hush(); rebuy(i); });
  };

  function withIt(start: number) {
    base = start;
    at(0, () => {
      tab(1);
      hush();
      peek();
      show(mid, false);
      show(clockFace, false);
      chips = [];
      seats.forEach((seat) => { show(seat.element, false); show(seat.value, false); seat.element.classList.remove("gone"); });
      say("Everyone scans Sam’s code.");
    });
    at(300, () => show(qr));
    [2, 0, 1, 3].forEach((seat, j) => at(700 + j * 260, () => show(seats[seat].element)));
    at(2200, () => { show(qr, false); say("Nobody has to pay up front."); setClock(1210, 0, 1210); });
    [0, 1, 3, 2].forEach((seat, j) => at(2400 + j * 110, () => buyIn(seat)));
    at(2900, () => middle("$160", "in play"));
    at(3900, () => setClock(1535, 5600));
    later(EARLY, 3900);
    at(5300, () => say("Rebuys take one tap."));
    ask(0, 5500);
    at(6600, () => middle("$200", "in play"));
    later(MORE, 7000);
    ask(3, 8000);
    at(9100, () => middle("$240", "in play"));
    later(LATE, 9300);
    at(10700, () => say("Everyone enters their own count."));
    [[0, 40, 40], [3, 60, 100], [2, 50, 150]].forEach(([seat, value, counted], j) =>
      at(11100 + j * 480, () => { setValue(seat, `$${value}`); middle(`$${counted}`, "of $240 counted"); }));
    at(12700, () => { setValue(1, "$110"); middle("$20 too much", "before anyone pays", true); say("Bad count? Everyone sees it."); peek("worry"); });
    at(14500, () => talk(1, "oops, it’s 90"));
    at(15300, () => { setValue(1, "$90", true); middle("$240", "all counted"); say("Fixed in seconds."); peek("glad"); });
    at(16600, hush);
    at(17000, () => finish(true));
  }

  /** Both halves in turn, or only the chosen one. */
  function play(part?: "without" | "with") {
    clear();
    if (part !== "with") without();
    if (part !== "without") withIt(part ? 0 : 17600);
    queue.sort((a, b) => a[0] - b[0]);
    // The first step shows at once, as a still picture for as long as it has to wait.
    tick(0);
    run();
  }

  function still() {
    clear();
    tab(1);
    finish(false);
  }

  // A tap that asks it to play also brings the whole card into view, where it can.
  const watch = () => stage.scrollIntoView({ block: "nearest", behavior: "smooth" });
  control.onclick = () => {
    if (mode === "done") {
      if (reduced.matches) return still();
      play();
      return watch();
    }
    paused = !paused;
    control.textContent = paused ? "Play" : "Pause";
    if (!paused) watch();
    run();
  };
  tabs.forEach((button, i) => {
    button.onclick = () => {
      if (reduced.matches) return still();
      play(i ? "with" : "without");
      watch();
    };
  });
  how.forEach((button, i) => {
    button.onclick = () => {
      bank = Boolean(i);
      how.forEach((other, k) => other.setAttribute("aria-pressed", String(k === i)));
      settle();
    };
  });

  const onResize = () => { size(); if (mode === "done") piles(); else render(); };
  window.addEventListener("resize", onResize);
  // It plays only where it can be seen: from most of the card (or of what a short screen fits)
  // until well under that, and then goes on from where it was.
  const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
    const share = entry.intersectionRect.height / Math.min(entry.boundingClientRect.height, window.innerHeight);
    if (share >= 0.6) offScreen = false;
    else if (share < 0.35) offScreen = true;
    run();
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });
  observer?.observe(stage);
  // "See an example" starts it over.
  const restart = () => { if (!reduced.matches) play(); };
  root.addEventListener("restart", restart);

  size();
  if (reduced.matches) still();
  else play();

  return () => {
    stopped = true;
    ace?.stop();
    window.cancelAnimationFrame(frame);
    window.removeEventListener("resize", onResize);
    root.removeEventListener("restart", restart);
    observer?.disconnect();
    seats.forEach((seat) => { seat.element.remove(); seat.bubble.remove(); seat.row.remove(); });
  };
}
