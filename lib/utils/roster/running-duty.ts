/**
 * How long a duty with a sector not on blocks is still RUNNING — one rule
 * for the FDP pipeline (`upcomingPlannedDuties`), the timeline
 * (`withRunningDuties`) and the dashboard's duty status (`fdpEndOf`).
 *
 * The owner, Nov 2026: "the timeline also assumes that flight has ended, it
 * should not assume unless logged by user or gate in can be derived from
 * fr24". So the clock alone never ends a duty: it runs until every sector's
 * IN is logged or a live source reports the landing. It used to be cut off
 * at the FDP maximum + the commander's 3 hours, and past that the timeline
 * jumped to the next duty with the flight still unlogged.
 *
 * Two things still end it, because neither is an assumption about the
 * flight:
 * - the NEXT duty's report — a pilot is never on two duties at once;
 * - a day past its planned end (`RUNNING_BACKSTOP_MIN`): a sector still
 *   unlogged then is a logbook gap (`isUnloggedPast`), not a flight in the air.
 */

/** How long past its landing, as last estimated, a sector with no IN is taken as NOT LOGGED rather than late. */
export const UNLOGGED_AFTER_MIN = 60

export const RUNNING_BACKSTOP_MIN = 24 * 60

/** The instant a duty planned to end at `plannedEndMs` stops being taken as running. */
export function runningUntilMs(plannedEndMs: number, nextStartMs?: number | null): number {
  const backstop = plannedEndMs + RUNNING_BACKSTOP_MIN * 60_000
  return nextStartMs != null && nextStartMs > plannedEndMs ? Math.min(backstop, nextStartMs) : backstop
}

/** Ground time past this absorbs a delay. */
const FULL_TURN_MS = 75 * 60_000

/**
 * How late a leg leaves because the one before it came in `delayMs` late, with
 * `groundMs` planned between them (null when unknown). The owner's 51 late
 * arrivals into a turn of 45 to 90 minutes left as late as they came in; two
 * hours at base makes it good.
 */
export function delayHandedOn(delayMs: number, groundMs: number | null): number {
  return Math.max(0, delayMs - Math.max(0, (groundMs ?? 0) - FULL_TURN_MS))
}
