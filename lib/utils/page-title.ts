/**
 * The window title of each page (Muse audit, Dec 2026): every page was
 * "OOOI", so a screen reader announced the same name on every navigation and
 * a desktop's tabs and history could not be told apart. "Logbook - OOOI",
 * as the sign-in page is already "Login - OOOI". The installed app's switcher
 * still shows the app's own name.
 */

const APP = "OOOI"

const EXACT: Record<string, string> = {
  "/": "Flight Deck",
  "/summary": "Summary",
  "/experience": "Experience",
  "/logbook": "Logbook",
  "/roster": "Logbook",
  "/aircraft": "Aircraft",
  "/aircraft/new": "New Aircraft",
  "/airports": "Airports",
  "/airports/new": "New Airport",
  "/crew": "Crew",
  "/notes": "Notes",
  "/currencies": "Currencies",
  "/fdp": "FDP",
  "/discrepancies": "Discrepancies",
  "/briefing": "Briefing",
  "/account": "Account",
  "/settings": "Settings",
  "/import": "Import & Export",
  "/recently-deleted": "Bin",
  "/feedback": "Feedback",
}

const UNDER: Array<[string, string]> = [
  ["/flights/", "Flight"],
  ["/aircraft/", "Aircraft"],
  ["/airports/", "Airport"],
  ["/crew/", "Crew Member"],
]

/** "Logbook - OOOI"; the app's name alone for a route it does not know. */
export function pageTitle(pathname: string | null | undefined): string {
  const path = (pathname || "/").replace(/\/+$/, "") || "/"
  const name = EXACT[path] ?? UNDER.find(([prefix]) => path.startsWith(prefix))?.[1]
  return name ? `${name} - ${APP}` : APP
}
