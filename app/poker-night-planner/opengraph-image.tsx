import { ImageResponse } from "next/og";

export const alt = "Mainpot poker night planner with a $40 starting stack example";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ display: "flex", alignItems: "center", gap: 66, width: "100%", height: "100%", padding: 76, background: "#f7f8f6", color: "#111512" }}>
      <div style={{ display: "flex", flexDirection: "column", width: 600 }}>
        <div style={{ fontSize: 28, fontWeight: 700 }}>Mainpot</div>
        <div style={{ fontSize: 80, fontWeight: 700, lineHeight: 1.03, letterSpacing: -4, marginTop: 42 }}>Poker night planner</div>
        <div style={{ fontSize: 29, color: "#48524a", marginTop: 30 }}>Chip stacks, blinds, and a printable host sheet.</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", width: 364, padding: 30, background: "white", border: "1px solid #cdd4cd", borderRadius: 20 }}>
        <div style={{ fontSize: 27, color: "#48524a" }}>Example cash stack</div>
        <div style={{ display: "flex", fontSize: 41, fontWeight: 700, margin: "7px 0 17px" }}>$40 per player</div>
        {[["$0.25", 8], ["$1", 8], ["$5", 1], ["$25", 1]].map(([value, count]) => (
          <div key={value} style={{ display: "flex", justifyContent: "space-between", fontSize: 26, padding: "9px 0", borderTop: "1px solid #dce2dc" }}>
            <span>{value}</span><span>× {count}</span>
          </div>
        ))}
      </div>
    </div>, size,
  );
}
