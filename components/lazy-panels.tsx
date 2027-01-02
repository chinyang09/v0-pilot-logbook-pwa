import { readyLazy, warmAtIdle } from "@/lib/utils/ready-lazy"

/**
 * What a flight or a duty opens, in chunks of their own: the form, its time
 * wheels, signature pad and photo reader were in the first load of EVERY page,
 * Account's included. Fetched at idle, so the first one opened is already here,
 * and named by the Logbook page, which the worker keeps for offline.
 */
export const FlightPanel = readyLazy(() => import("@/components/flight-detail").then((m) => m.FlightDetail))
export const FlightFormPanel = readyLazy(() => import("@/components/flight-form").then((m) => m.FlightForm))
export const DutyPanel = readyLazy(() => import("@/components/roster/logbook-duty-panel").then((m) => m.LogbookDutyPanel))

export const warmPanels = () => warmAtIdle([FlightPanel, FlightFormPanel, DutyPanel])
