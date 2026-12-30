import { ImageResponse } from "next/og";
import { brandTileSvg } from "@/lib/brand-mark";
import { SHARE_IMAGE_SIZE } from "@/lib/site";

const TILE = `data:image/svg+xml,${encodeURIComponent(brandTileSvg())}`;

export function renderPublicShareImage({
  heading,
  detail,
  rows,
}: {
  heading: string;
  detail: string;
  /** Without rows the card is replaced by the app tile. */
  rows?: readonly (readonly [string, string])[];
}) {
  return new ImageResponse(
    (
      <div style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: "64px 72px",
        background: "#ffffff",
        color: "#1d1a19",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 29, fontWeight: 700 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src={TILE} width={52} height={52} />
          Mainpot
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 588 }}>
            <div style={{ fontSize: 67, fontWeight: 700, letterSpacing: -3, lineHeight: 1.04 }}>{heading}</div>
            <div style={{ color: "#575456", fontSize: 27, marginTop: 24, lineHeight: 1.35 }}>{detail}</div>
          </div>
          {rows ? <div style={{
            display: "flex",
            flexDirection: "column",
            width: 420,
            border: "1px solid #ebe6e9",
            borderRadius: 18,
            background: "white",
            overflow: "hidden",
          }}>
            {rows.map(([label, amount], index) => (
              <div key={label} style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "22px 25px",
                borderTop: index === 0 ? "0 solid transparent" : "1px solid #ebe6e9",
                fontSize: 23,
                background: index === 0 ? "#5a2a6b" : "white",
                color: index === 0 ? "white" : "#5a2a6b",
              }}>
                <span>{label}</span>
                <span style={{ fontWeight: 700 }}>{amount}</span>
              </div>
            ))}
          </div> : (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="" src={TILE} width={360} height={360} style={{ marginLeft: 30 }} />
          )}
        </div>
        <div style={{ display: "flex", borderTop: "1px solid #ebe6e9", paddingTop: 19, fontSize: 22, color: "#575456" }}>
          mainpot.app
        </div>
      </div>
    ),
    SHARE_IMAGE_SIZE,
  );
}
