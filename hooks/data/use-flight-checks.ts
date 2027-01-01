"use client"

import { useMemo } from "react"
import { useDiscrepancies } from "./use-discrepancies"
import { useFlights } from "./use-flights"
import { useLostValues } from "./use-lost-values"
import { useAmended, useSentBack } from "./use-sign-requests"
import { openImportNotes } from "@/lib/utils/roster/discrepancy-kinds"
import { CHECK_PREFIX, checkLogbook, type FlightCheck } from "@/lib/utils/flight-check"
import type { FlightLog } from "@/types/entities/flight.types"

// One pass over the logbook serves every reader of the same list.
let last: { flights: readonly FlightLog[]; settled: string; checks: FlightCheck[] } | null = null

function checksOf(flights: readonly FlightLog[], settled: string): FlightCheck[] {
  if (last?.flights === flights && last.settled === settled) return last.checks
  const checks = checkLogbook(flights, new Set(settled ? settled.split("|") : []))
  last = { flights, settled, checks }
  return checks
}

/** What looks like a slip in the logbook, newest first, less what the pilot has said is right (`flight-check.ts`). */
export function useFlightChecks(): FlightCheck[] {
  const { flights } = useFlights()
  const { discrepancies } = useDiscrepancies()
  const settled = useMemo(() => discrepancies.filter((d) => d.resolved && d.id.startsWith(CHECK_PREFIX)).map((d) => d.id).sort().join("|"), [discrepancies])
  return useMemo(() => checksOf(flights, settled), [flights, settled])
}

/** How many things on the Discrepancies page want the pilot: flights with a detail to check, left unsigned or amended by a signer, open import notes, and a value another device's edit replaced. */
export function useDiscrepanciesAsking(): number {
  const checks = useFlightChecks()
  const sentBack = useSentBack()
  const amended = useAmended()
  const { discrepancies } = useDiscrepancies()
  const lost = useLostValues()
  return useMemo(() => new Set([...checks.map((c) => c.flightId), ...sentBack.map((s) => s.flight.id), ...amended.map((a) => a.flight.id)]).size + openImportNotes(discrepancies).length + lost.length, [checks, sentBack, amended, discrepancies, lost])
}
