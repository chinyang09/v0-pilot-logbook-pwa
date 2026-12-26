import type React from "react"
import {
  Gauge,
  ChartColumn,
  Sigma,
  Book,
  Plane,
  Users,
  MapPin,
  NotebookPen,
  Award,
  Clock,
  TriangleAlert,
  Settings,
  Trash2,
  ArrowDownUp,
} from "lucide-react"
import type { NavTab } from "@/types/db/stores.types"

/**
 * Every destination a tab bar can carry — the nav draws from it and Settings ›
 * Navigation previews and edits with it, so the two cannot disagree about a
 * tab's name, icon or page. The choices are the sidebar's own destinations
 * (`nav-sections.tsx`), in its order (`NAV_TAB_CHOICES`).
 */
export const TAB_CONFIG: Record<
  NavTab,
  {
    label: string
    icon: React.ComponentType<{ className?: string }>
    href: string
    isActive: (pathname: string) => boolean
  }
> = {
  dashboard: {
    // The Flight Deck: the app's home (the owner, Nov 2026 — the flight
    // dashboard and the summary are two pages). The Summary, without a tab
    // of its own, lights it.
    label: "Flight Deck",
    icon: Gauge,
    href: "/",
    isActive: (p) => p === "/" || p === "/summary" || p === "/experience",
  },
  summary: {
    label: "Summary",
    icon: ChartColumn,
    href: "/summary",
    isActive: (p) => p === "/summary",
  },
  experience: {
    label: "Experience",
    icon: Sigma,
    href: "/experience",
    isActive: (p) => p === "/experience",
  },
  logbook: {
    label: "Logbook",
    icon: Book,
    href: "/logbook",
    // The pages with no tab of their own that are ABOUT the logbook light it:
    // Duty & Compliance (Currencies, FDP, Discrepancies — the record checked
    // against the rules and the company's) and the Bin (deleted entries).
    isActive: (p) =>
      p === "/logbook" ||
      p?.startsWith("/flights/") ||
      p === "/currencies" ||
      p === "/recently-deleted" ||
      p === "/discrepancies" ||
      p === "/fdp",
  },
  aircraft: {
    label: "Aircraft",
    icon: Plane,
    href: "/aircraft",
    isActive: (p) => p === "/aircraft" || p?.startsWith("/aircraft/"),
  },
  crew: {
    label: "Crew",
    icon: Users,
    href: "/crew",
    isActive: (p) => p === "/crew" || p?.startsWith("/crew/"),
  },
  airports: {
    label: "Airports",
    icon: MapPin,
    href: "/airports",
    isActive: (p) => p === "/airports" || p?.startsWith("/airports/"),
  },
  notes: {
    label: "Notes",
    icon: NotebookPen,
    href: "/notes",
    isActive: (p) => p === "/notes",
  },
  currencies: {
    label: "Currencies",
    icon: Award,
    href: "/currencies",
    isActive: (p) => p === "/currencies",
  },
  settings: {
    label: "Settings",
    icon: Settings,
    href: "/settings",
    isActive: (p) => p === "/settings" || p === "/account",
  },
  fdp: {
    label: "FDP",
    icon: Clock,
    href: "/fdp",
    isActive: (p) => p === "/fdp",
  },
  discrepancies: {
    label: "Discrepancies",
    icon: TriangleAlert,
    href: "/discrepancies",
    isActive: (p) => p === "/discrepancies",
  },
  import: {
    label: "Import",
    icon: ArrowDownUp,
    href: "/import",
    isActive: (p) => p === "/import" || p === "/briefing",
  },
  bin: {
    label: "Bin",
    icon: Trash2,
    href: "/recently-deleted",
    isActive: (p) => p === "/recently-deleted",
  },
}

/** What Settings offers, in the sidebar's order. (Roster is the logbook with its duties on, Account a row of Settings.) */
export const NAV_TAB_CHOICES: readonly NavTab[] = [
  "dashboard",
  "summary",
  "experience",
  "logbook",
  "aircraft",
  "airports",
  "crew",
  "notes",
  "currencies",
  "fdp",
  "discrepancies",
  "import",
  "settings",
  "bin",
]
