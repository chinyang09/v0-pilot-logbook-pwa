"use client"

/**
 * The next days of the roster as a message for the people at home
 * (`lib/utils/roster/share-roster.ts`). What will be sent is on the page
 * before it is: a pilot reads it once, then it goes to the family chat.
 */

import { useEffect, useMemo, useState } from "react"
import { Share2 } from "lucide-react"
import { FormSection } from "@/components/ui/form-section"
import { FoldRow, SelectRow } from "@/components/ui/settings-row"
import { ActionRow } from "@/components/ui/action-row"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useScheduleEntries } from "@/hooks/data"
import { useDeckFlights } from "@/hooks/data/use-flights"
import { placeName } from "@/lib/airports/place-name"
import { ensureAirportDatabase } from "@/lib/db"
import { useAirportsByIcao } from "@/hooks/data/use-airports-by-icao"
import { useCheckTimes } from "@/hooks/use-check-times"
import { HOME_ZONE } from "@/lib/utils/home-clock"
import { rosterPlaces, rosterShareText } from "@/lib/utils/roster/share-roster"
import { shareText } from "@/lib/utils/share-flight"
import { formatInstant } from "@/lib/utils/tz-format"
import { showToast } from "@/lib/utils/undo-toast"

const DAYS = [
  { value: "7", label: "7 Days" },
  { value: "14", label: "14 Days" },
  { value: "28", label: "28 Days" },
] as const
type Days = (typeof DAYS)[number]["value"]
const DAYS_KEY = "ooo:share-roster-days"

function savedDays(): Days {
  try {
    const kept = localStorage.getItem(DAYS_KEY)
    return DAYS.find((d) => d.value === kept)?.value ?? "7"
  } catch {
    return "7"
  }
}

export function ShareRoster() {
  // As the Flight Deck has them: a leg still flying gets in when it says.
  const { flights } = useDeckFlights()
  const { display } = usePreferences().preferences
  const { scheduleEntries } = useScheduleEntries()
  const timesOn = useCheckTimes()
  const [now] = useState(() => Date.now())
  const [days, setDays] = useState<Days>(savedDays)
  const [open, setOpen] = useState(false)
  // Two days back: a duty begun yesterday may be where the pilot is.
  const places = useMemo(() => rosterPlaces(flights, new Date(now - 2 * 86_400_000).toISOString().slice(0, 10)), [flights, now])
  const airports = useAirportsByIcao(places)
  // A device that has never listed an airport has none to name: home reads cities, not codes.
  useEffect(() => {
    if (places.length > 0) void ensureAirportDatabase().catch(() => {})
  }, [places.length])
  const text = useMemo(
    () =>
      rosterShareText({
        flights,
        entries: scheduleEntries,
        nowMs: now,
        days: Number(days),
        placeOf: (code) => {
          const a = airports.get(code)
          return placeName(code, a?.city, a?.name)
        },
        timesOn,
        clock: (ms) => formatInstant(ms, { ...display, useZuluTime: false }, HOME_ZONE),
        zoneName: "Singapore",
        zone: HOME_ZONE,
      }),
    [flights, scheduleEntries, now, days, airports, timesOn, display],
  )

  const choose = (next: Days) => {
    setDays(next)
    try {
      localStorage.setItem(DAYS_KEY, next)
    } catch {}
  }
  const share = async () => {
    const done = await shareText(text)
    if (done === "copied") showToast("Roster copied")
    else if (done === "failed") showToast("Couldn't share the roster")
  }

  return (
    <FormSection title="Share Roster">
      <SelectRow label="Next" value={days} options={[...DAYS]} onValueChange={choose} />
      <FoldRow label="Preview" open={open} onToggle={() => setOpen((o) => !o)} />
      {open && (
        <p data-selectable className="row-divider max-h-[26rem] select-text overflow-y-auto overscroll-contain whitespace-pre-line px-4 py-4 text-[13px] leading-snug text-muted-foreground scrollbar-hide">
          {text}
        </p>
      )}
      <div className="p-3">
        <ActionRow label="Share" icon={<Share2 aria-hidden />} onClick={() => void share()} />
      </div>
    </FormSection>
  )
}
