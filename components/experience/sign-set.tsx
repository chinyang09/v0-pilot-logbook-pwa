"use client"

/**
 * One signature on a captain's list of sectors — asked for on the Experience
 * page (Not Signed Yet) and on the Flight Deck, where that captain is on the
 * duty (`UnsignedAsk`, `components/dashboard/flight/details.tsx`).
 */

import { useFlightDay } from "@/hooks/use-flight-day"
import { useMemo, useState } from "react"
import { SignatureDialog } from "@/components/signature-dialog"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useFlights, usePersonnel } from "@/hooks/data"
import { signFlights, unsignFlights, updatePersonnel } from "@/lib/db"
import { EXIT_MS } from "@/lib/motion"
import { formatDay, formatDayRange } from "@/lib/utils/date"
import { parseHours, type UnsignedGroup } from "@/lib/utils/experience"
import { formatMinutesDisplay } from "@/lib/utils/time"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"

const minutesOf = (hhmm: string | undefined) => parseHours(hhmm ?? "") ?? 0

/** The sectors of a captain's list one signature may go on: nothing signed already (by the co-pilot, say) or locked. */
export const signable = (g: UnsignedGroup) => g.flights.filter((f) => !f.signature && !f.isLocked)

/** The captain signs their list: the same screen a flight is signed on, saying what it covers. */
export function SignSet({ group, name, onClose }: { group: UnsignedGroup; name: string; onClose: () => void }) {
  const { preferences } = usePreferences()
  const dayOf = useFlightDay()
  const { personnel } = usePersonnel()
  const { refresh } = useFlights()
  // The list as it stood when it was opened: what the captain was shown is what is signed.
  const [flights] = useState(() => signable(group))
  const [open, setOpen] = useState(true)
  const hours = formatMinutesDisplay(flights.reduce((n, f) => n + minutesOf(f.picusTime), 0), preferences.display.timeFormat)
  const id = group.picId || group.picName
  const crew = useMemo(
    () => [{ id, name: group.picName, role: "pic" as const, licenseNumber: personnel.find((p) => p.id === group.picId)?.licenceNumber }],
    [id, group, personnel],
  )
  const ids = flights.map((f) => f.id)
  return (
    <SignatureDialog
      open={open}
      onClose={() => {
        setOpen(false)
        // Unmounted once its exit has played.
        window.setTimeout(onClose, EXIT_MS)
      }}
      title={flights.length === 1 ? `Sign ${flights[0].flightNumber || "Flight"}` : `Sign ${flights.length} Sectors`}
      covers={`${flights.length === 1 ? formatDay(dayOf(flights[0])) : formatDayRange(dayOf(flights[flights.length - 1]), dayOf(flights[0]))} · ${hours} ${name}`}
      flightCrew={crew}
      onLicenseUpdate={(crewId, licenceNumber) => {
        if (group.picId) void updatePersonnel(crewId, { licenceNumber })
      }}
      onSave={(signature) => {
        void signFlights(ids, signature)
          .then(async (signed) => {
            await refresh()
            showUndoToast(`${signed.length === 1 ? "1 sector" : `${signed.length} sectors`} signed by ${group.picName}`, async () => {
              await unsignFlights(signed, signature)
              await refresh()
            })
          })
          .catch((err) => {
            console.error("[Experience] Signing a set failed:", err)
            void refresh()
            showToast("Not every sector was signed. Try again.")
          })
      }}
    />
  )
}
