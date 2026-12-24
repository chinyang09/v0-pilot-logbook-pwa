/**
 * The detail panel's selection for what happened to a flight — `divert:<id>`
 * for its Divert form, `cancel:<id>` for one cancelled after the report,
 * `extend:<id>` / `shorten:<id>` for the commander's discretion over its
 * duty's FDP or the rest before it — beside a flight's own id, wherever a flight opens (`components/flight-detail.tsx`).
 * `…:form:<id>` was opened from the flight itself and goes back to it.
 */
const FROM_FORM = "form:"

const keyOf = (prefix: string) => (flightId: string, fromForm = false) => `${prefix}${fromForm ? FROM_FORM : ""}${flightId}`

const parserOf = (prefix: string) => (selection: string | null | undefined): { flightId: string; fromForm: boolean } | null => {
  if (!selection?.startsWith(prefix)) return null
  const rest = selection.slice(prefix.length)
  const fromForm = rest.startsWith(FROM_FORM)
  const flightId = fromForm ? rest.slice(FROM_FORM.length) : rest
  return flightId ? { flightId, fromForm } : null
}

export const divertKey = keyOf("divert:")
export const parseDivertKey = parserOf("divert:")
export const cancelKey = keyOf("cancel:")
export const parseCancelKey = parserOf("cancel:")

export const extendKey = keyOf("extend:")
export const parseExtendKey = parserOf("extend:")
export const shortenKey = keyOf("shorten:")
export const parseShortenKey = parserOf("shorten:")
