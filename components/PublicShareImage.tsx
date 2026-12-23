import { ImageResponse } from "next/og";
import { SHARE_IMAGE_SIZE } from "@/lib/site";

export function renderPublicShareImage({
  heading,
  detail,
  rows,
}: {
  heading: string;
  detail: string;
  rows: readonly (readonly [string, string])[];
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
        background: "#f7f8f6",
        color: "#111512",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 29, fontWeight: 700 }}>
          <div style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 48,
            height: 52,
            padding: 10,
            border: "1px solid #d7ddd7",
            borderRadius: 10,
            background: "white",
          }}>
            <svg aria-hidden="true" height={28} viewBox="0 0 24 24" width={28}>
              <path d="M12 2C9.95 5.6 4 9.02 4 14.13A4.12 4.12 0 0 0 8.12 18.25c1.14 0 2.18-.47 2.94-1.23-.23 1.82-.97 3.23-2.31 4.98h6.5c-1.34-1.75-2.08-3.16-2.31-4.98a4.15 4.15 0 0 0 7.06-2.89C20 9.02 14.05 5.6 12 2Z" fill="currentColor" />
            </svg>
          </div>
          Mainpot
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 588 }}>
            <div style={{ fontSize: 67, fontWeight: 700, letterSpacing: -3, lineHeight: 1.04 }}>{heading}</div>
            <div style={{ color: "#525c54", fontSize: 27, marginTop: 24, lineHeight: 1.35 }}>{detail}</div>
          </div>
          <div style={{
            display: "flex",
            flexDirection: "column",
            width: 420,
            border: "1px solid #d7ddd7",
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
                borderTop: index === 0 ? "0 solid transparent" : "1px solid #e3e7e3",
                fontSize: 23,
                background: index === 0 ? "#111512" : "white",
                color: index === 0 ? "white" : "#111512",
              }}>
                <span>{label}</span>
                <span style={{ fontWeight: 700 }}>{amount}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", borderTop: "1px solid #d7ddd7", paddingTop: 19, fontSize: 22, color: "#525c54" }}>
          mainpot.app
        </div>
      </div>
    ),
    SHARE_IMAGE_SIZE,
  );
}
