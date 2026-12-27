"use client"

import type { GlyphKey } from "@/components/nav-glyph"

export interface NavItem {
  label: string
  href: string
  /** Its icon (`NavGlyph`), which moves when the row is chosen. */
  glyph: GlyphKey
}

export interface NavSection {
  label: string
  /**
   * Whether the section draws its heading. A section whose one item carries
   * the section's own name ("Dashboard", "Logbook") does not: a heading
   * reading LOGBOOK over a row reading Logbook is one word twice, and a
   * collapse chevron over a single row hides nothing worth hiding.
   */
  heading: boolean
  items: NavItem[]
}

/**
 * The sidebar, in the order a pilot reaches for it (the owner's structure,
 * Nov 2026): what am I legal for, what have I flown, the record — three rows
 * of their own, no heading over them (the owner: "flight deck, summary and
 * logbook, each its own") — then the reference data it is written against,
 * the rules it is checked against, what comes in and goes out, and the app.
 */
export const navSections: NavSection[] = [
  {
    label: "Home",
    heading: false,
    items: [
      { label: "Flight Deck", href: "/", glyph: "dashboard" },
      { label: "Summary", href: "/summary", glyph: "summary" },
      { label: "Experience", href: "/experience", glyph: "experience" },
      { label: "Logbook", href: "/logbook", glyph: "logbook" },
    ],
  },
  {
    label: "Database",
    heading: true,
    items: [
      { label: "Aircraft", href: "/aircraft", glyph: "aircraft" },
      { label: "Airports", href: "/airports", glyph: "airports" },
      { label: "Crew", href: "/crew", glyph: "crew" },
      { label: "Notes", href: "/notes", glyph: "notes" },
    ],
  },
  {
    label: "Duty & Compliance",
    heading: true,
    items: [
      { label: "Currencies", href: "/currencies", glyph: "currencies" },
      { label: "FDP", href: "/fdp", glyph: "fdp" },
      { label: "Discrepancies", href: "/discrepancies", glyph: "discrepancies" },
    ],
  },
  {
    label: "System",
    heading: true,
    items: [
      { label: "Settings", href: "/settings", glyph: "settings" },
      {
        label: "Import & Export",
        href: "/import",
        glyph: "import",
      },
      { label: "Bin", href: "/recently-deleted", glyph: "bin" },
      {
        label: "Feedback",
        href: "/feedback",
        glyph: "feedback",
      },
    ],
  },
]

/**
 * Pages reached FROM another, with no row of their own (the owner, 25 Dec
 * 2026): the account is a row at the top of Settings. The parent's row stays
 * lit while it is open, and its Back goes to where the pilot came from, else
 * to the parent (`useParentBack`). The discrepancies were one for two days,
 * under Import & Export, and could not be found ("I don't see any
 * discrepancies navigation anymore"): the logbook's own checks are there too.
 */
export const PAGE_PARENT: Readonly<Record<string, string>> = {
  "/account": "/settings",
}

/** Every page the nav leads to, in sidebar order, then the ones under them (warmed at idle alike). */
export const navHrefs: string[] = [...navSections.flatMap((s) => s.items.map((i) => i.href)), ...Object.keys(PAGE_PARENT)]
