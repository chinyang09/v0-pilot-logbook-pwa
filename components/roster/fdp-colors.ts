/**
 * The FDP page's colours, shared by its rolling chart and duty timeline — the
 * PALETTE's tokens, read as the Flight Deck's timeline reads them (Dec 2026:
 * the page kept a steel blue, a sage and a yellow of its own whatever palette
 * the pilot chose). What has happened is INK, what is scheduled is the ACCENT,
 * a breach is the status red. SVG takes them through `style` (a `var()` is not
 * read in a presentation attribute).
 */
export const FDP_COLORS = {
  /** A duty, flown or scheduled — ink, as the deck draws it. */
  duty: "var(--foreground)",
  /** Flight time flown — ink. */
  flight: "var(--foreground)",
  /** What is still SCHEDULED: the accent, as a leg still to fly is everywhere. */
  planned: "var(--primary)",
  /** A Legality Check what-if — a duty added to the roster to test it. */
  scenario: "var(--chart-3)",
  /** A limit broken, a rest short. */
  violation: "var(--status-error)",
} as const
