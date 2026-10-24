import { ImageResponse } from "next/og"
import { iconDataUri } from "@/lib/icon"

export const alt = "MathPad — a math notebook that shows its work"
export const size = { width: 1200, height: 630 }
export const contentType = "image/png"

const LINES: [string, string | null][] = [
  ["price = 12.50", null],
  ["qty = 4", null],
  ["total = price * qty =>", "50"],
  ["5 km in miles =>", "3.1069 miles"],
]

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "#FBF8F1",
          backgroundImage:
            "linear-gradient(rgba(60,90,160,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(60,90,160,0.08) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
          color: "#232847",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={iconDataUri()} width={72} height={72} alt="" />
          <div style={{ fontSize: 56, fontWeight: 700 }}>MathPad</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 40, fontFamily: "monospace" }}>
          {LINES.map(([code, answer]) => (
            <div key={code} style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <span>{code}</span>
              {answer && (
                <span style={{ background: "#F6DD5E", padding: "2px 14px", borderRadius: 8, fontWeight: 700 }}>{answer}</span>
              )}
            </div>
          ))}
        </div>
        <div style={{ fontSize: 34, color: "#55597a" }}>A math notebook that shows its work. Free, private, open source.</div>
      </div>
    ),
    size,
  )
}
