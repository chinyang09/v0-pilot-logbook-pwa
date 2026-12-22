/**
 * Where each time was read — what the photo check outlines
 * (`locateReadTimes`). On the seven REAL MCDU photos every time read is
 * placed on the token that holds it, below its own label; on the time
 * summary the ACTUAL column, never the PLANNED one beside it.
 */

import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { extractFlightData, locateReadTimes, type OcrResult } from "../oooi-extractor"

const DIR = path.join(__dirname, "fixtures", "mcdu")
const FIELDS = ["outTime", "offTime", "onTime", "inTime"] as const

/** The text under a region: every result whose box overlaps its middle. */
function textAt(results: OcrResult[], r: { x: number; y: number; w: number; h: number }): string {
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  return results
    .filter((o) => {
      const xs = o.box.map((p) => p[0])
      const ys = o.box.map((p) => p[1])
      return cx >= Math.min(...xs) && cx <= Math.max(...xs) && cy >= Math.min(...ys) && cy <= Math.max(...ys)
    })
    .map((o) => o.text)
    .join(" ")
}

describe("where each time was read on the photo", () => {
  for (let n = 1; n <= 7; n++) {
    it(`places every time read on MCDU photo ${n} on the figure that holds it`, () => {
      const all = JSON.parse(fs.readFileSync(path.join(DIR, `mcdu-${n}.ocr.json`), "utf8")) as Record<string, OcrResult[]>
      const results = all.pipeline
      const data = extractFlightData(results)
      const at = locateReadTimes(results, data)
      for (const k of FIELDS) {
        if (!data[k]) {
          expect(at[k]).toBeUndefined()
          continue
        }
        const r = at[k]
        expect(r).toBeDefined()
        const digits = data[k]!.replace(":", "")
        expect(textAt(results, r!).replace(/[Oo]/g, "0")).toContain(digits)
        expect(r!.w).toBeGreaterThan(0)
      }
      // No two times on one spot.
      const spots = FIELDS.map((k) => at[k]).filter(Boolean).map((r) => `${Math.round(r!.x)}:${Math.round(r!.y)}`)
      expect(new Set(spots).size).toBe(spots.length)
    })
  }

  it("takes the ACTUAL column on the time summary, even where PLANNED reads the same", () => {
    const box = (text: string, x: number, y: number): OcrResult => {
      const w = Math.max(30, text.length * 12)
      return { text, confidence: 0.95, box: [[x, y], [x + w, y], [x + w, y + 24], [x, y + 24]] }
    }
    const results = [
      box("TYPE", 150, 240), box("PLANNED", 680, 240), box("ACTUAL", 1140, 240),
      box("Off Block", 150, 320), box("01:25 UTC", 680, 320), box("27 Jul", 1140, 320), box("01:25", 1300, 320),
      box("Takeoff", 150, 400), box("01:30 UTC", 680, 400), box("27 Jul", 1140, 400), box("01:43", 1300, 400),
      box("Landing", 150, 480), box("04:53 UTC", 680, 480), box("27 Jul", 1140, 480), box("05:12", 1300, 480),
      box("On Block", 150, 560), box("05:03 UTC", 680, 560), box("27 Jul", 1140, 560), box("05:15", 1300, 560),
    ]
    const at = locateReadTimes(results, { confidence: 1, outTime: "01:25", offTime: "01:43", onTime: "05:12", inTime: "05:15" })
    expect(at.outTime!.x).toBeGreaterThanOrEqual(1300)
    expect(Math.round(at.outTime!.y)).toBe(320)
    expect(Math.round(at.inTime!.y)).toBe(560)
  })

  it("leaves out a time it cannot find", () => {
    expect(locateReadTimes([], { confidence: 0, outTime: "01:00" })).toEqual({})
  })
})
