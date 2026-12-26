/**
 * A flight put on the schedule something else has for it — the OFP's, or the
 * live one where the company has retimed it. Its report and the duty's other
 * sectors are the form's to offer (`RetimeNote`). Never a locked one; Undo in
 * the toast.
 */

import { updateFlight, userDb } from "@/lib/db"
import { refreshAllData } from "@/hooks/data/use-db"
import { forgetTimes, rememberTimes } from "@/lib/utils/retime"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { OtherSchedule } from "@/lib/briefing/leg-brief"

export async function takeSchedule(flightId: string, patch: OtherSchedule["patch"], said: string): Promise<void> {
  const was = await userDb.flights.get(flightId)
  if (!was || was.isLocked) return
  if (was.scheduledOut !== patch.scheduledOut) rememberTimes(was)
  if (!(await updateFlight(flightId, patch))) return
  await refreshAllData()
  showUndoToast(`${was.flightNumber} ${said}${was.reportTime ? " · report unchanged" : ""}`, async () => {
    forgetTimes(flightId)
    await updateFlight(flightId, { date: was.date, scheduledOut: was.scheduledOut, scheduledIn: was.scheduledIn })
    await refreshAllData()
  })
}
