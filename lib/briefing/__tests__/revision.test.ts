/**
 * A revised briefing imported over the one held (`revision.ts`), on the REAL
 * TR124 WSSS–ZGHA package of 23 Dec 26: one PDF holding OFP 3 on 9V-NCH and
 * OFP 4 on 9V-NCA. Every figure below is copied off the two printed OFPs.
 * (Trimmed: the OFPs whole, of the bulletins only their first pages.)
 */

import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { parseBriefing, plansOf } from "../parse"
import { prepBriefing } from "../prep"
import { aircraftChange, importMessage, importsMessage, nextToFly, reviseBriefing, revisionChanges, revisionSummary, type ImportOutcome } from "../revision"
import type { Briefing } from "../types"

const read = (name: string): string[][] => JSON.parse(readFileSync(path.join(__dirname, "fixtures", `${name}.pages.json`), "utf8"))
const pages = read("tr124-wsss-zgha")
const latest = parseBriefing(pages)
const old = parseBriefing(pages, 3)

describe("a package holding two plans", () => {
  it("is read from the newest — its aeroplane, fuel and number together", () => {
    expect(plansOf(pages)).toEqual([3, 4])
    expect(latest.flight).toMatchObject({ number: "TR124", date: "2026-12-23", ofpVersion: "4", registration: "9V-NCA" })
    expect(latest.fuel.inTanks.kg).toBe(14362)
    expect(latest.weights.zfw.planned).toBe(70175)
    expect(latest.route.text).toContain("A461 YIN A461 MEXON")
  })
  it("still gives the plan it replaced", () => {
    expect(old.flight).toMatchObject({ number: "TR124", date: "2026-12-23", ofpVersion: "3", registration: "9V-NCH" })
    expect(old.fuel.inTanks.kg).toBe(14422)
    expect(old.route.text).toContain("A461 MIKIP A461 MEXON")
  })
})

describe("the revision", () => {
  const outcome = reviseBriefing(old, latest, pages)
  const revision = outcome.kind === "revised" ? outcome.briefing.revision! : null
  const row = (label: string) => revision?.changes.find((c) => c.label === label)

  it("names the aeroplane first, then all that moved with it", () => {
    expect(revision).toMatchObject({ ofpVersion: "3", registration: "9V-NCH" })
    expect(revision!.changes[0]).toMatchObject({ kind: "aircraft", before: "9V-NCH A321-271NX", after: "9V-NCA A321-271NX" })
    expect(row("Block")).toMatchObject({ before: "14,422 kg", after: "14,362 kg" })
    expect(row("Trip")).toMatchObject({ before: "10,991 kg", after: "10,943 kg" })
    expect(row("Min diversion")).toMatchObject({ before: "2,481 kg", after: "2,472 kg" })
    expect(row("ZFW")).toMatchObject({ before: "70,098 kg", after: "70,175 kg" })
    expect(row("Level steps")).toMatchObject({ before: "FL350 · DUMOL 340 · BEKOL 331 · MIKIP 351", after: "FL350 · DUMOL 340 · BEKOL 331 · YIN 351" })
    // The same on both plans: not a change.
    for (const same of ["Taxi", "Additional", "Trip time", "SID", "STAR", "Scheduled out", "Cruise level"]) expect(row(same)).toBeUndefined()
    expect(revisionSummary(revision!)).toBe("9V-NCA, was 9V-NCH • Route • Levels • Fuel • Weights")
  })
  it("is taken off the PDF's own older plan, whatever a mis-read copy held", () => {
    // What the build before this kept: OFP 4's figures under OFP 3's number and aeroplane.
    const misread: Briefing = { ...latest, flight: { ...latest.flight, ofpVersion: "3", registration: "9V-NCH" } }
    const again = reviseBriefing(misread, latest, pages)
    expect(again.kind === "revised" && again.briefing.revision!.changes).toEqual(revision!.changes)
  })
  it("falls back on the stored copy when the PDF no longer holds that plan", () => {
    const two: Briefing = { ...old, flight: { ...old.flight, ofpVersion: "2" } }
    const o = reviseBriefing(two, latest, pages)
    expect(o.kind === "revised" && aircraftChange(o.briefing.revision!)).toBe("9V-NCA, was 9V-NCH")
  })
  it("a first import has none, the same plan again keeps what it had, an older one is not taken", () => {
    expect(reviseBriefing(null, latest, pages)).toEqual({ kind: "first", briefing: latest })
    const held = outcome.kind === "revised" ? outcome.briefing : latest
    const same = reviseBriefing(held, latest, pages)
    expect(same).toMatchObject({ kind: "same", briefing: { revision } })
    expect(reviseBriefing(latest, old, pages)).toEqual({ kind: "older" })
  })
  it("does not follow the brief onto another flight prepared from it", () => {
    const held = outcome.kind === "revised" ? outcome.briefing : latest
    const next = prepBriefing(held, { flightNumber: "TR124", date: "2026-12-30", dep: "WSSS", arr: "ZGHA", scheduledOut: "10:15", scheduledIn: "15:05", aircraftReg: "", aircraftType: "" })
    expect(next.revision).toBeUndefined()
  })
  it("says when a NOTAM's words stand and its dates moved, and when one is new or gone", () => {
    const [first, second] = latest.notams.items
    const moved: Briefing = { ...latest, notams: { ...latest.notams, items: latest.notams.items.slice(1).map((n) => (n.key === second.key ? { ...n, toMs: Date.UTC(2027, 0, 9, 17, 30) } : n)) } }
    const changes = revisionChanges(latest, moved)
    expect(changes.find((c) => c.label.endsWith(second.id))?.after).toMatch(/9 Jan 27 1730Z/)
    expect(changes.find((c) => c.label.endsWith(first.id) && !c.after)).toBeTruthy()
    expect(changes.every((c) => c.kind === "notam")).toBe(true)
  })
})

describe("what the import says", () => {
  const revised = reviseBriefing(old, latest, pages)
  const data = revised.kind === "revised" ? revised.briefing : latest
  const of = (kind: ImportOutcome["kind"], plan = "4"): ImportOutcome => ({
    kind,
    plan,
    record: { flightNumber: "TR124", dep: "WSSS", arr: "ZGHA", ofpVersion: "4", data },
    notams: 135,
    newNotams: 2,
  })
  it("always names the OFP it now holds", () => {
    expect(importMessage(of("revised"))).toBe("TR124 OFP 3 → OFP 4 · 9V-NCA, was 9V-NCH • Route • Levels • Fuel • Weights")
    expect(importMessage(of("first"))).toBe("TR124 WSSS–ZGHA OFP 4 saved · 135 NOTAMs, 2 new")
    expect(importMessage(of("same"))).toBe("TR124 OFP 4 read again · same plan")
    expect(importMessage(of("older", "3"))).toBe("TR124 OFP 3 is older · kept OFP 4")
  })
  it("names each of several, and that an aeroplane changed", () => {
    const back = { ...of("first"), record: { ...of("first").record, flightNumber: "TR125", ofpVersion: "3" } }
    expect(importsMessage([of("revised"), back])).toBe("TR124 OFP 4, TR125 OFP 3 · aircraft changed")
    expect(importsMessage([of("first"), back])).toBe("TR124 OFP 4, TR125 OFP 3 saved")
  })

  it("a turnaround read together opens on the sector flown next, whichever file came last", () => {
    const out = { record: { data: latest } }
    const back = { record: { data: parseBriefing(read("tr125-zgha-wsss")) } }
    expect(nextToFly([out, back], Date.UTC(2026, 11, 23, 8))).toBe(out)
    expect(nextToFly([back, out], Date.UTC(2026, 11, 23, 8))).toBe(out)
    // On the ground at Changsha it is the way home.
    expect(nextToFly([out, back], Date.UTC(2026, 11, 23, 15))).toBe(back)
    expect(nextToFly([out, back], Date.UTC(2026, 11, 30))).toBe(back)
    expect(nextToFly([], 0)).toBeNull()
  })
})
