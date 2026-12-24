/**
 * The detail panel's selection for a flight's Divert form — `divert:<id>`,
 * beside a flight's own id — wherever a flight opens (`components/flight-detail.tsx`).
 * `divert:form:<id>` was opened from the flight itself and goes back to it.
 */
const PREFIX = "divert:"
const FROM_FORM = "form:"

export const divertKey = (flightId: string, fromForm = false) => `${PREFIX}${fromForm ? FROM_FORM : ""}${flightId}`

export function parseDivertKey(selection: string | null | undefined): { flightId: string; fromForm: boolean } | null {
  if (!selection?.startsWith(PREFIX)) return null
  const rest = selection.slice(PREFIX.length)
  const fromForm = rest.startsWith(FROM_FORM)
  const flightId = fromForm ? rest.slice(FROM_FORM.length) : rest
  return flightId ? { flightId, fromForm } : null
}
