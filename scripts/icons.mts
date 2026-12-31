/**
 * Draws every app icon from Ace's drawing: `node scripts/icons.mts [card|face|peek|white] [folder]`.
 * Writes into the repo; with a folder, also writes the files that are uploaded by hand.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
// @ts-expect-error Node executes this TypeScript script directly and requires the extension.
import { COORDINATES_PER_COMMAND, DRAWINGS, SHAPES } from "../components/ace/drawing.ts";

export const CHOICE = "face";

const PLUM = "#5a2a6b";
const LILAC = "#d9b8e8";
const WHITE = "#fff";

const [, letter, nose, leftEye, rightEye] = DRAWINGS.neutral.map((values, shape) => {
  let i = 0;
  return [...SHAPES[shape]].map((command) => command + values.slice(i, (i += COORDINATES_PER_COMMAND[command])).join(" ")).join("");
});
/** The drawn card without its arms and legs. */
const CARD = "M103.8 16Q177.7 9.4 251.9 6.9Q276 8 274.4 32.3Q280.7 141.8 297.1 250.4Q302 268 284.9 273.7Q200 283 112 291Q98 291 96.2 274.2Q83.1 159.5 78.6 44.2Q80 20 103.8 16Z";
/** His nose without the mouth under it. */
const SPADE = "M192.4 125C196.2 137.3 225 145.4 226.4 165.2C227.1 175.6 220.2 182.6 211.6 183.2C206.3 183.6 202.6 181.8 203.4 178.7C203.6 189.4 204.8 200 212 209L181 211C189 202 190.2 190 188.9 179.7C190.1 182.6 186.7 184.9 181.4 185.3C172.8 185.9 165 179.9 164.2 169.6C162.8 149.7 190.3 137.7 192.4 125Z";

/** A shape drawn larger about its own middle, then moved. */
const moved = (path: string, [x, y]: [number, number], by: number, dx: number, dy: number) =>
  `<path transform="translate(${x + dx} ${y + dy}) scale(${by}) translate(${-x} ${-y})" d="${path}"/>`;

/** Eyes and nose. A small icon has no room for a mouth, and keeps clear ground between the three. */
const face = (small: boolean) => small
  ? moved(leftEye, [145.2, 117.1], 1.2, -17, -10) + moved(rightEye, [238, 110.7], 1.2, 17, -10) + moved(SPADE, [195, 168], 1.05, -3, 16)
  : [leftEye, rightEye, nose].map((path) => `<path d="${path}"/>`).join("");

interface Framing {
  /** The point of the drawing put at `to`, on a 512 square. */
  from: [number, number];
  to?: [number, number];
  scale: number;
  turn?: number;
}

type Size = "large" | "small" | "maskable";

export const OPTIONS: Record<string, { label: string; ground: string; card: boolean; letter: boolean } & Record<Size, Framing>> = {
  card: {
    label: "A. His card, turned, on plum", ground: PLUM, card: true, letter: true,
    large: { from: [190, 149], scale: 1.38, turn: -8 },
    small: { from: [190, 149], scale: 1.62 },
    maskable: { from: [190, 149], scale: 1.08, turn: -8 },
  },
  face: {
    label: "B. His face, filling the icon", ground: LILAC, card: false, letter: false,
    large: { from: [191.5, 160], scale: 2.6, turn: -4 },
    small: { from: [192, 150], scale: 2.55 },
    maskable: { from: [191.5, 160], scale: 1.9, turn: -4 },
  },
  peek: {
    label: "C. Peeking up from the bottom", ground: PLUM, card: true, letter: true,
    large: { from: [190, 7], to: [256, 92], scale: 1.75, turn: 5 },
    small: { from: [190, 7], to: [256, 56], scale: 1.9 },
    maskable: { from: [190, 7], to: [256, 100], scale: 1.3, turn: 5 },
  },
  white: {
    label: "D. His card on white", ground: WHITE, card: true, letter: true,
    large: { from: [190, 149], scale: 1.45 },
    small: { from: [190, 149], scale: 1.72 },
    maskable: { from: [190, 149], scale: 1.12 },
  },
};

const place = ({ from, to = [256, 256], scale, turn = 0 }: Framing) =>
  `translate(${to[0]} ${to[1]}) rotate(${turn}) scale(${scale}) translate(${-from[0]} ${-from[1]})`;

const svg = (body: string, size = 512) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`;

/** One option as a square icon; `round` gives it the corners a launcher does not add itself. */
export function icon(name: string, kind: Size = "large", { round = false, size = 512 } = {}) {
  const option = OPTIONS[name];
  const rx = round ? ` rx="112"` : "";
  return svg(
    `<clipPath id="c"><rect width="512" height="512"${rx}/></clipPath><g clip-path="url(#c)">`
    + `<rect width="512" height="512" fill="${option.ground}"/><g transform="${place(option[kind])}">`
    + (option.card ? `<path fill="${LILAC}" d="${CARD}"/>` : "")
    + `<g fill="${PLUM}">${face(kind === "small")}`
    + (option.letter && kind === "large" ? `<path fill-rule="evenodd" d="${letter}"/>` : "")
    + `</g></g></g>`, size);
}

/** The option in one color, for Android's themed icon and notification badge. */
export function silhouette(name: string, { scale = 1.5, size = 512, small = false } = {}) {
  if (!OPTIONS[name].card) {
    return svg(`<g fill="${WHITE}" transform="${place({ from: [192, small ? 150 : 158], scale: scale * 1.6 })}">${face(small)}</g>`, size);
  }
  return svg(
    `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="400"><path fill="#fff" d="${CARD}"/><g fill="#000">${face(small)}</g></mask>`
    + `<g transform="${place({ from: [190, 149], scale })}"><rect width="400" height="400" fill="#fff" mask="url(#m)"/></g>`, size);
}

/** An .ico holding one PNG per size. */
function ico(images: [number, Buffer][]) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(([size, png], i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at);
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map(([, png]) => png)]);
}

export async function renderer() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  return {
    // Through a canvas, which keeps the alpha channel Google Play asks for even where nothing is clear.
    async png(markup: string, size: number) {
      const data = await page.evaluate(async ([markup, size]) => {
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
        await image.decode();
        const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
        canvas.getContext("2d")!.drawImage(image, 0, 0, size, size);
        return canvas.toDataURL().split(",")[1];
      }, [markup, size] as const);
      return Buffer.from(data, "base64");
    },
    close: () => browser.close(),
  };
}

async function write(path: string, data: string | Buffer) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

async function main(name: string, outside?: string) {
  if (!OPTIONS[name]) throw new Error(`Choose one of: ${Object.keys(OPTIONS).join(", ")}`);
  const { png, close } = await renderer();
  const rounded = (size: number) => png(icon(name, "large", { round: true }), size);
  const square = (size: number) => png(icon(name), size);
  const tab = (size: number) => png(icon(name, "small", { round: true }), size);
  const maskable = (size: number) => png(icon(name, "maskable"), size);

  await write("public/mainpot-ace.svg", `${icon(name, "small", { round: true, size: 32 })}\n`);
  await write("public/mainpot-ace-32.png", await tab(32));
  await write("public/favicon.ico", ico([[16, await tab(16)], [32, await tab(32)], [48, await tab(48)]]));
  await write("public/mainpot-ace-touch.png", await square(180));
  await write("public/mainpot-ace-192.png", await rounded(192));
  await write("public/mainpot-ace-512.png", await rounded(512));
  await write("public/mainpot-ace-maskable-512.png", await maskable(512));
  // Android draws a badge from its transparency alone.
  await write("public/mainpot-ace-badge.png", await png(silhouette(name, { scale: 1.7, small: true }), 96));

  const res = "android/app/src/main/res";
  for (const [density, times] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    await write(`${res}/mipmap-${density}/ic_launcher.png`, await rounded(48 * times));
    await write(`${res}/mipmap-${density}/ic_maskable.png`, await maskable(Math.round(82 * times)));
    await write(`${res}/mipmap-${density}/ic_monochrome.png`, await png(silhouette(name, { scale: 1.0 }), 108 * times));
    await write(`${res}/drawable-${density}/splash.png`, await rounded(300 * times));
    await write(`${res}/drawable-${density}/ic_notification_icon.png`, await png(silhouette(name, { scale: 1.6, small: true }), 24 * times));
  }

  if (outside) {
    await write(join(outside, "google-consent-120.png"), await square(120));
    await write(join(outside, "play-store-512.png"), await square(512));
    await write(join(outside, "avatar-1024.png"), await square(1024));
  }
  await close();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2] ?? CHOICE, process.argv[3]);
