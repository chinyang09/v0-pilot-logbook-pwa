"use client";

/** The sections still to come, drawn as they will stand. */
import type React from "react";

export function LowerPlaceholder({ lowerSentinelRef }: { lowerSentinelRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    // A screen's height, so the scroller is as tall as a scroll restore
    // within the first screen needs — drawn as the sections still to
    // come (still, not pulsing: nothing repaints while they mount). It
    // was a blank gap a fast scroll could reach on a slow phone (Muse
    // audit, Dec 2026).
    <div ref={lowerSentinelRef} aria-hidden className="h-dvh space-y-4">
      {[3, 4].map((rows, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-card-edge bg-card">
          <div className="bg-muted/30 px-4 py-2.5">
            <div className="h-3 w-16 rounded bg-muted" />
          </div>
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} className="row-divider flex items-center justify-between px-4 py-4">
              <div className="h-3.5 w-24 rounded bg-muted" />
              <div className="h-3.5 w-12 rounded bg-muted" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
