/**
 * A new flight as THIS pilot logs one: the seat, the role and PF or PM their
 * settings and crew card give, themselves in that seat. The logbook's Add and
 * a duty accepted by phone both start here.
 */

import { getLoggingProfile, getUserPreferences, isLiveFlight, userDb } from "@/lib/db"
import { createEmptyFlightLog } from "@/lib/utils/flight-calculations"
import { isOperatedFlight } from "@/lib/utils/entry-type"
import { nonPicPfRoleOf, roleForSeat, seatOf } from "@/lib/utils/roster/pilot-role"

/**
 * With no seat on the card, the most recent real flight's role is the best
 * guess left (a seat changes on upgrade, not between flights).
 */
async function lastPilotRole() {
  const latest = await userDb.flights
    .orderBy("date")
    .reverse()
    .filter((f) => isLiveFlight(f) && isOperatedFlight(f) && !!f.pilotRole)
    .first()
  return latest?.pilotRole
}

/**
 * The seat a new flight starts in comes from the pilot's "This is me" crew
 * card: a captain is PIC, a first officer is SIC — or, flying, whatever their
 * card says they log a flown leg as (PICUS). They are also put in that seat as
 * "Self", the way every import writes them.
 *
 * It used to be PIC for everyone, so a first officer entering flights by hand
 * corrected it on every entry — and a missed correction is not cosmetic: the
 * role times derive from `pilotRole`, so the block went into PIC hours.
 */
export async function newFlightOn(date: string) {
  const prefs = await getUserPreferences().catch(() => null)
  // PF or PM is the pilot's own setting (Settings › Logging).
  const empty = createEmptyFlightLog({ pilotFlying: prefs?.logging?.newFlightPilotFlying })
  const self = await getLoggingProfile().catch(() => null)
  const seat = seatOf(self)
  let seating: Partial<typeof empty> = {}
  if (self && seat) {
    const pilotRole = roleForSeat(seat, empty.pilotFlying, nonPicPfRoleOf(self, prefs?.importDefaults?.nonPicPfRole, date))
    seating =
      seat === "captain"
        ? { pilotRole, picId: self.id, picName: "Self" }
        : { pilotRole, sicId: self.id, sicName: "Self" }
  } else {
    const pilotRole = await lastPilotRole().catch(() => undefined)
    if (pilotRole) seating = { pilotRole }
  }
  return { ...empty, ...seating, date }
}
