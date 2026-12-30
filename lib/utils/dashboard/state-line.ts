/**
 * The duty tile's first line: the state, then — muted at its right — what the
 * duty asks of the body and its day. On a half-width tile (~140–160px) both
 * did not fit, and it was the STATE that was cut: "DUTY CO  25 DEC · WOCL"
 * (Dec 2026). So the state is never cut: it takes its short form, and the
 * words beside it are the ones that fit, the load before the day (the flight
 * tile prints the date large; nothing else on the deck says WOCL). Pure.
 */

/** What a phone's half row holds beside the gap, at 12px (measured in capitals until 30 Dec 2026; small letters are narrower). */
const NARROW_CHARS = 15

const SHORT: Record<string, string> = { "Duty Complete": "Complete" }

export function stateLine(state: string, day: string | undefined, load: readonly string[], cols: number): { state: string; aside: string } {
  const all = [day, ...load].filter((w): w is string => !!w)
  if (cols >= 2.5) return { state, aside: all.join(" · ") }
  const short = SHORT[state] ?? state
  const kept: string[] = []
  let used = short.length
  // " · " takes about two letters' room.
  for (const w of [...load, ...(day ? [day] : [])]) {
    const cost = w.length + (kept.length > 0 ? 2 : 0)
    if (used + cost > NARROW_CHARS) continue
    kept.push(w)
    used += cost
  }
  return { state: kept.length > 0 || state.length > NARROW_CHARS ? short : state, aside: all.filter((w) => kept.includes(w)).join(" · ") }
}
