import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { acePaths, type AcePose } from "@/components/ace/animate";
import { SHARE_IMAGE_SIZE } from "@/lib/site";
import { SPADE_PATH } from "@/lib/spade";

const PLUM = "#5a2a6b";
const LILAC = "#d9b8e8";
const MARK = 84;

const svg = (viewBox: string, body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`)}`;

const SPADE = svg("0 0 24 25", `<path fill="#fff" d="${SPADE_PATH}"/>`);
const CHIP = svg("0 0 48 48", `<g fill="none"><circle cx="24" cy="24" r="16.5" stroke="#fff" stroke-width="15"/><circle cx="24" cy="24" r="18.5" stroke="#9a6fae" stroke-width="6.5" stroke-dasharray="9.7 9.67" transform="rotate(-105 24 24)"/></g>`);

const ace = (pose: AcePose) => svg("60 0 330 378", acePaths(pose)
  .map((path, i) => `<path fill="${i === 0 || i === 6 ? LILAC : PLUM}" fill-rule="evenodd" d="${path}"/>`)
  .join(""));

const font = (file: string) => readFile(join(process.cwd(), "components/share-fonts", file));

/** A link preview laid out like the home page's hero. Text is sized to read at 300px wide. */
export async function renderPublicShareImage({ heading, detail, pose }: {
  heading: readonly string[];
  detail: readonly string[];
  pose: AcePose;
}) {
  const [medium, heavy, logo] = await Promise.all(["gabarito-500.ttf", "gabarito-800.ttf", "caprasimo-400.ttf"].map(font));
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", position: "relative", width: "100%", height: "100%", padding: "56px 72px", background: PLUM, color: "#fff", fontFamily: "Gabarito" }}>
        {/* The wordmark of components/Logo.tsx. */}
        <div style={{ display: "flex", alignItems: "baseline", fontFamily: "Caprasimo", fontSize: MARK, lineHeight: 1 }}>
          <span>ma</span>
          <span style={{ display: "flex", position: "relative" }}>
            ı
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" src={SPADE} width={MARK * 0.36} height={MARK * 0.374} style={{ position: "absolute", bottom: MARK * 0.7, left: "50%", marginLeft: MARK * -0.18 }} />
          </span>
          <span>np</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src={CHIP} width={MARK * 0.575} height={MARK * 0.575} style={{ margin: `0 ${MARK * 0.035}px` }} />
          <span>t</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 64, fontSize: 94, fontWeight: 800, letterSpacing: -2, lineHeight: 1.06 }}>
          {heading.map((line) => <span key={line}>{line}</span>)}
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 30, fontSize: 40, fontWeight: 500, lineHeight: 1.35, color: "#eadff0" }}>
          {detail.map((line) => <span key={line}>{line}</span>)}
        </div>
        {/* Ace stands on the chip band. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" src={ace(pose)} width={330} height={378} style={{ position: "absolute", right: 36, bottom: 28 }} />
        <div style={{ display: "flex", position: "absolute", left: 0, bottom: 0, width: SHARE_IMAGE_SIZE.width, height: 28 }}>
          {Array.from({ length: 10 }, (_, i) => <div key={i} style={{ position: "absolute", left: 72 + i * 130, width: 56, height: 28, background: LILAC }} />)}
        </div>
      </div>
    ),
    {
      ...SHARE_IMAGE_SIZE,
      fonts: [
        { name: "Gabarito", data: medium, weight: 500 },
        { name: "Gabarito", data: heavy, weight: 800 },
        { name: "Caprasimo", data: logo, weight: 400 },
      ],
    },
  );
}
