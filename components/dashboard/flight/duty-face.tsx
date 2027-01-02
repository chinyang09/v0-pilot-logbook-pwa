"use client"

/** The Duty & FDP tile. */

import { cn } from "@/lib/utils"
import { TONE } from "./instruments"
import { DutyClockFace } from "./duty-clock"
import type { FlightBrief } from "./model"
import type { TileSize } from "@/lib/utils/dashboard/bento"

/**
 * Duty and rest, one card: where the pilot stands now and what it asks of
 * them, in the tone of that answer alone. A lapsed currency is the currency
 * card's to say — it used to lead this one ("Tightest 90-Day Recency") and
 * then said it again two cards down.
 */
export function DutyFace({ brief, inCard = false, size }: { brief: FlightBrief; inCard?: boolean; size?: TileSize }) {
  return (
    <>
      <div
        aria-hidden
        className={cn("pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b to-transparent", TONE[brief.status.dutyState].glow)}
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <DutyClockFace brief={brief} inCard={inCard} size={size} />
      </div>
    </>
  )
}
