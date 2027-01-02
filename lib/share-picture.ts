import { acePaths } from "@/components/ace/animate";
import { formatSignedMoney } from "./format";

const WIDTH = 1080;
const EDGE = 80;
const BRAND = "#5a2a6b";
const LILAC = "#d9b8e8";
const INK = "#1a1a1a";
const BORDER = "#ebe6e9";

export interface PictureInput {
  gameName: string;
  date: Date;
  results: { name: string; net: number }[];
}

/** Breaks between words, and inside a word too long for one line. */
function wrap(context: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word;
    if (context.measureText(joined).width <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const letter of word) {
      if (line && context.measureText(line + letter).width > width) {
        lines.push(line);
        line = "";
      }
      line += letter;
    }
  }
  return line ? [...lines, line] : lines;
}

/** The night's results as one PNG, drawn on this device in the app's font. */
export async function drawResults({ gameName, date, results }: PictureInput): Promise<File> {
  const family = getComputedStyle(document.body).fontFamily;
  const font = (weight: number, size: number) => `${weight} ${size}px ${family}`;
  // Only the app's own face: loading the whole list fails where its Arial stand-in is not installed.
  const [face] = family.split(",");
  const text = gameName + results.map((row) => row.name).join("");
  await Promise.all([500, 700, 800].map((weight) => document.fonts.load(`${weight} 40px ${face}`, text)));

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = font(800, 72);
  const title = wrap(context, gameName, WIDTH - EDGE * 2 - 240);
  context.font = font(500, 44);
  const rows = results.map((row) => ({ ...row, lines: wrap(context, row.name, WIDTH - EDGE * 2 - 260) }));
  const header = Math.max(330, 190 + title.length * 84);
  canvas.width = WIDTH;
  canvas.height = header + 40 + rows.reduce((total, row) => total + 44 + row.lines.length * 56, 0) + 130;

  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = BRAND;
  context.fillRect(0, 0, WIDTH, header);
  context.fillStyle = LILAC;
  for (let x = 40; x < WIDTH; x += 80) context.fillRect(x, header - 18, 40, 18);

  context.textBaseline = "alphabetic";
  context.fillStyle = "#fff";
  context.font = font(800, 72);
  title.forEach((line, i) => context.fillText(line, EDGE, 140 + i * 84));
  context.font = font(500, 40);
  context.fillStyle = "#eadff0";
  context.fillText(date.toLocaleDateString("en-US", { dateStyle: "long" }), EDGE, 140 + title.length * 84);

  // Ace stands on the chip band. His drawing is 330 wide and 378 tall, from x = 60.
  context.save();
  const scale = 0.6;
  context.translate(WIDTH - EDGE - 390 * scale, header - 18 - 378 * scale);
  context.scale(scale, scale);
  acePaths("glad").forEach((path, i) => {
    context.fillStyle = i === 0 || i === 6 ? LILAC : BRAND;
    context.fill(new Path2D(path), i === 1 ? "evenodd" : "nonzero");
  });
  context.restore();

  let top = header + 40;
  for (const [index, row] of rows.entries()) {
    if (index) {
      context.fillStyle = BORDER;
      context.fillRect(EDGE, top, WIDTH - EDGE * 2, 2);
    }
    context.fillStyle = INK;
    context.font = font(500, 44);
    row.lines.forEach((line, i) => context.fillText(line, EDGE, top + 66 + i * 56));
    context.font = font(700, 44);
    context.textAlign = "right";
    context.fillText(formatSignedMoney(row.net), WIDTH - EDGE, top + 66);
    context.textAlign = "left";
    top += 44 + row.lines.length * 56;
  }

  context.fillStyle = BRAND;
  context.font = font(700, 32);
  context.textAlign = "center";
  context.fillText("mainpot.app", WIDTH / 2, canvas.height - 48);

  const blob = await new Promise<Blob>((done, fail) => canvas.toBlob((made) => (made ? done(made) : fail(new Error("No picture."))), "image/png"));
  return new File([blob], "mainpot-results.png", { type: "image/png" });
}
