"use client"

import type { GlyphKey } from "@/components/nav-glyph"

export interface NavItem {
  label: string
  href: string
  /** Its icon (`NavGlyph`), which moves when the row is chosen. */
  glyph: GlyphKey
  /** What the page holds, said once — the link's tooltip and accessible description. */
  description?: string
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
      { label: "Flight Deck", href: "/", glyph: "dashboard", description: "This or the next duty, at a glance" },
      { label: "Summary", href: "/summary", glyph: "summary", description: "What you have flown, by period" },
      { label: "Experience", href: "/experience", glyph: "experience", description: "Career hours, types and landings" },
      { label: "Logbook", href: "/logbook", glyph: "logbook", description: "Your primary flight records" },
    ],
  },
  {
    label: "Database",
    heading: true,
    items: [
      { label: "Aircraft", href: "/aircraft", glyph: "aircraft", description: "Master fleet records" },
      { label: "Airports", href: "/airports", glyph: "airports", description: "Aerodrome database" },
      { label: "Crew", href: "/crew", glyph: "crew", description: "Colleague and pilot directory" },
      { label: "Notes", href: "/notes", glyph: "notes", description: "What you keep on each route and airport" },
    ],
  },
  {
    label: "Duty & Compliance",
    heading: true,
    items: [
      { label: "Currencies", href: "/currencies", glyph: "currencies" },
      { label: "FDP", href: "/fdp", glyph: "fdp" },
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
        description: "Company reports, briefings, LogTen",
      },
      { label: "Bin", href: "/recently-deleted", glyph: "bin" },
      {
        label: "Feedback",
        href: "/feedback",
        glyph: "feedback",
        description: "Report a bug or ask for a change",
      },
    ],
  },
]

/**
 * Pages reached FROM another, with no row of their own (the owner, 25 Dec
 * 2026): the account is a row at the top of Settings, and the discrepancies
 * are what an import leaves, a row on Import & Export. Their parent's row
 * stays lit while they are open, and their Back goes to where the pilot came
 * from, else to the parent (`useParentBack`).
 */
export const PAGE_PARENT: Readonly<Record<string, string>> = {
  "/account": "/settings",
  "/discrepancies": "/import",
}

/** Every page the nav leads to, in sidebar order, then the ones under them (warmed at idle alike). */
export const navHrefs: string[] = [...navSections.flatMap((s) => s.items.map((i) => i.href)), ...Object.keys(PAGE_PARENT)]
