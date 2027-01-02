/** The sections under the first screen, mounted a beat after it. */
import type React from "react";
import { useState, useRef, useLayoutEffect, startTransition, useEffect } from "react";
import { flushSync } from "react-dom";
import { mayDeferLowerSections, LOWER_STAGES } from "@/components/flight-form/depth";
export function useLowerSections(scrollContainerRef: React.RefObject<HTMLDivElement | null>) {
  // --- The sections under the first screen mount a beat after it ---
  // Opening a flight mounted all ~50 rows in the task the tap started; on a
  // phone everything under the FLIGHT section is below the screen. They
  // render in a TRANSITION once the first screen is laid out — unless the
  // screen already shows where they start (a tablet's tall panel), when they
  // are rendered before that frame paints, so nothing ever pops in on screen.
  const [lowerStage, setLowerStage] = useState(() => (mayDeferLowerSections() ? 0 : LOWER_STAGES));
  const lowerSentinelRef = useRef<HTMLDivElement>(null);
  const lowerRafRef = useRef(0);
  // After EVERY commit until the sections are in, not once on mount: a form
  // opened on a flight its query has not answered yet renders nothing first
  // (no scroller, no sentinel), and a check made only then never came again —
  // the lower half stayed the placeholders until the form was opened afresh
  // (the owner's iPad recording, Dec 2026). One check in flight at a time,
  // and a re-render does not cancel it.
  useLayoutEffect(() => {
    if (lowerStage !== 0 || lowerRafRef.current) return;
    if (!scrollContainerRef.current || !lowerSentinelRef.current) return;
    // Decided in the first frame's animation callback: it runs before that
    // frame's paint, so a synchronous render from it still lands in the frame
    // and nothing ever pops in on screen. The read is that frame's own
    // layout, taken early, not an extra one.
    lowerRafRef.current = requestAnimationFrame(() => {
      lowerRafRef.current = 0;
      const scroller = scrollContainerRef.current;
      const sentinel = lowerSentinelRef.current;
      const visible = !scroller || !sentinel || sentinel.getBoundingClientRect().top < scroller.getBoundingClientRect().bottom;
      if (visible) flushSync(() => setLowerStage(LOWER_STAGES));
      else startTransition(() => setLowerStage(1));
    });
  });
  useEffect(
    () => () => {
      cancelAnimationFrame(lowerRafRef.current);
      lowerRafRef.current = 0;
    },
    [],
  );
  // The rest a group at a time, a task apart: one commit of all of them was
  // a ~55ms task at a 4× throttle (a commit cannot be sliced).
  useEffect(() => {
    if (lowerStage < 1 || lowerStage >= LOWER_STAGES) return;
    const id = setTimeout(() => startTransition(() => setLowerStage((n) => Math.min(LOWER_STAGES, n + 1))), 0);
    return () => clearTimeout(id);
  }, [lowerStage]);

  return { lowerStage, lowerSentinelRef };
}
