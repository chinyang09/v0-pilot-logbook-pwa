"use client"

import { AllFlightsLink, FlightLink } from "@/components/flight-history-rows"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { useCrewHistory } from "@/hooks/data"

/**
 * When the pilot last flew with this crew member, how often, and the next
 * rostered flight together (`crewFlyingHistory`). Each flight opens in the
 * logbook. Nothing shows for a card never flown with — an empty section is
 * one more thing to read.
 */
export function CrewFlyingTogether({ crewId, name }: { crewId: string; name: string }) {
  const history = useCrewHistory().get(crewId)
  if (!history || (!history.last && !history.next)) return null
  return (
    <FormSection title="Flying Together">
      {history.last && <FlightLink label="Last Flown" flight={history.last} />}
      {history.count > 1 ? <AllFlightsLink search={name} label="Flights Together" value={String(history.count)} /> : <ReadOnlyRow label="Flights Together" value={String(history.count)} />}
      {history.next && <FlightLink label="Next" flight={history.next} />}
    </FormSection>
  )
}
