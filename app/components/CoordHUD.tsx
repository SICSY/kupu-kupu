"use client";

import type { TrackPoint } from "./ButterflyScene";

export default function CoordHUD({ points, showMarkers }: { points: TrackPoint[]; showMarkers: boolean }) {
  const visible = showMarkers && points.length >= 2;
  const scale = 1280 / Math.max(1, typeof window === "undefined" ? 800 : window.innerHeight);

  const at = (index: number) => points[index % points.length];

  const marks = visible
    ? points.map((pt, i) => {
        const b = at(i + 2);
        const c = at(i + 4);
        const dx = c.screenX - pt.screenX;
        const dy = c.screenY - pt.screenY;
        return {
          id: pt.id,
          ax: pt.screenX,
          ay: pt.screenY,
          bw: (b.screenX - pt.screenX) * 1.6,
          bh: (b.screenY - pt.screenY) * 1.8,
          cx: (pt.screenX + c.screenX) / 2 + dy * 0.25,
          cy: (pt.screenY + c.screenY) / 2 - dx * 0.25,
          ex: c.screenX,
          ey: c.screenY,
          text: `x: ${Math.round(pt.screenX * scale)}  y: ${Math.round(pt.screenY * scale)}`,
          duplicate: i % 3 === 0,
        };
      })
    : [];

  return (
    <>
      {/* Corner brackets */}
      {(["tl", "tr", "bl", "br"] as const).map((c) => (
        <div
          key={c}
          className={[
            "fixed w-6 h-6 border-cyan-400/40 border-solid z-20 pointer-events-none",
            c === "tl" ? "top-4 left-4 border-t-2 border-l-2" : "",
            c === "tr" ? "top-4 right-4 border-t-2 border-r-2" : "",
            c === "bl" ? "bottom-4 left-4 border-b-2 border-l-2" : "",
            c === "br" ? "bottom-4 right-4 border-b-2 border-r-2" : "",
          ].join(" ")}
        />
      ))}

      {/* Scanline sweep */}
      <div className='fixed inset-x-0 h-px z-10 pointer-events-none animate-scanline bg-gradient-to-r from-transparent via-cyan-300/15 to-transparent' />

      {/* Dashed connector curves */}
      <svg className='fixed inset-0 z-20 w-full h-full pointer-events-none' aria-hidden>
        {marks.map((m) => (
          <path key={`curve-${m.id}`} d={`M ${m.ax} ${m.ay} Q ${m.cx} ${m.cy} ${m.ex} ${m.ey}`} fill='none' stroke='rgba(255,255,255,0.65)' strokeWidth={1} strokeDasharray='4 4' />
        ))}
      </svg>

      {/* Large tracking boxes, coordinates and dots */}
      {marks.map((m) => (
        <div key={`mark-${m.id}`}>
          {Math.abs(m.bw) > 12 && Math.abs(m.bh) > 12 && (
            <div
              className='fixed z-20 pointer-events-none animate-scanpulse'
              style={{
                left: Math.min(m.ax, m.ax + m.bw),
                top: Math.min(m.ay, m.ay + m.bh),
                width: Math.abs(m.bw),
                height: Math.abs(m.bh),
                border: "1px solid rgba(230,40,50,0.95)",
                boxShadow: "0 0 8px rgba(230,40,50,0.25)",
              }}
            />
          )}

          <div
            className='fixed z-20 pointer-events-none font-mono whitespace-nowrap uppercase animate-flicker'
            style={{
              left: m.ax + 4,
              top: m.ay - 14,
              fontSize: 10,
              color: "#fff",
              textShadow: "0 0 6px #0ff, 0 0 14px #08f",
            }}
          >
            {m.text}
          </div>

          {m.duplicate && (
            <div
              className='fixed z-20 pointer-events-none font-mono whitespace-nowrap uppercase'
              style={{
                left: m.ax + 4,
                top: m.ay - 3,
                fontSize: 10,
                color: "#fff",
                opacity: 0.75,
                textShadow: "0 0 6px #0ff",
              }}
            >
              {m.text}
            </div>
          )}

          <div
            className='fixed z-20 pointer-events-none'
            style={{
              left: m.ax - 2,
              top: m.ay - 2,
              width: 4,
              height: 4,
              background: "#2f4",
              boxShadow: "0 0 6px #2f4",
            }}
          />
        </div>
      ))}
    </>
  );
}
