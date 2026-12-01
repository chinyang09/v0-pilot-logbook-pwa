import { describe, expect, it } from "vitest"
import { centredCircle, largestCircle } from "../largest-circle"

describe("largestCircle", () => {
  it("keeps off EVERY rectangle, a tie for the centre included (the owner: the ring over the wind)", () => {
    // The Airport tile at 153×186, its corners (reserved and real) and the 4px gap, as measured.
    const g = 4
    const box = (l: number, t: number, w: number, h: number) => ({ left: l - g, top: t - g, right: l + w + g, bottom: t + h + g })
    const avoid = [box(0, 0, 74, 18), box(71, 0, 82, 28), box(0, 171, 93, 15), box(75, 171, 78, 15), box(0, 0, 49, 18), box(67, 0, 86, 28), box(0, 171, 35, 15), box(91, 171, 62, 15)]
    const c = largestCircle(153, 186, avoid)!
    const dist = (q: (typeof avoid)[number]) => Math.hypot(Math.max(q.left - c.x, 0, c.x - q.right), Math.max(q.top - c.y, 0, c.y - q.bottom))
    for (const q of avoid) expect(dist(q)).toBeGreaterThanOrEqual(c.r - 1e-9)
  })

  it("fills an empty box, centred", () => {
    expect(largestCircle(100, 60, [])).toEqual({ x: 50, y: 30, r: 30 })
  })

  it("keeps clear of the text in the corners", () => {
    const corners = [
      { left: 0, top: 0, right: 40, bottom: 20 },
      { left: 120, top: 0, right: 160, bottom: 30 },
      { left: 0, top: 120, right: 50, bottom: 140 },
      { left: 110, top: 125, right: 160, bottom: 140 },
    ]
    const c = largestCircle(160, 140, corners)!
    expect(c).not.toBeNull()
    for (const q of corners) {
      const dx = Math.max(q.left - c.x, 0, c.x - q.right)
      const dy = Math.max(q.top - c.y, 0, c.y - q.bottom)
      expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(c.r - 1e-9)
    }
    expect(c.r).toBeGreaterThan(50)
    expect(c.r).toBeLessThanOrEqual(70)
    expect(Math.abs(c.x - 80)).toBeLessThanOrEqual(160 * 0.15)
  })

  it("moves the ring down when the text is all at the top", () => {
    const c = largestCircle(100, 160, [
      { left: 0, top: 0, right: 100, bottom: 40 },
    ])!
    expect(c.r).toBe(50)
    expect(c.y).toBeGreaterThanOrEqual(90)
  })

  it("answers nothing for an empty box", () => {
    expect(largestCircle(0, 100, [])).toBeNull()
  })
})

describe("centredCircle — the Airport tile's ring", () => {
  it("is centred in the box, as large as the corners' text allows", () => {
    const c = centredCircle(200, 160, [
      { left: 0, top: 0, right: 60, bottom: 50 },
      { left: 150, top: 120, right: 200, bottom: 160 },
    ])
    expect(c).toMatchObject({ x: 100, y: 80 })
    // The nearest corner box: (60, 50) from (100, 80) is 50 away.
    expect(c!.r).toBeCloseTo(50)
  })
  it("never larger than the box's shorter half", () => {
    expect(centredCircle(300, 100, [])).toEqual({ x: 150, y: 50, r: 50 })
  })
  it("null when the text covers the centre", () => {
    expect(centredCircle(100, 100, [{ left: 0, top: 0, right: 100, bottom: 100 }])).toBeNull()
  })
})
