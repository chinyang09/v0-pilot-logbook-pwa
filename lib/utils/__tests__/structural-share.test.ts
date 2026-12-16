import { describe, expect, it } from "vitest"
import { deepEqual, shareUnchanged } from "../structural-share"

describe("deepEqual", () => {
  it("compares plain data by value", () => {
    expect(deepEqual({ a: 1, b: [1, { c: "x" }] }, { a: 1, b: [1, { c: "x" }] })).toBe(true)
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false)
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false)
    expect(deepEqual([], {})).toBe(false)
    expect(deepEqual(null, {})).toBe(false)
    expect(deepEqual(NaN, NaN)).toBe(true)
    expect(deepEqual(new Date(5), new Date(5))).toBe(true)
    expect(deepEqual(new Date(5), new Date(6))).toBe(false)
  })
})

describe("shareUnchanged", () => {
  const row = (id: string, v: number) => ({ id, v, nested: { list: [v] } })

  it("returns the previous array when nothing moved", () => {
    const prev = [row("a", 1), row("b", 2)]
    const next = [row("a", 1), row("b", 2)]
    expect(shareUnchanged(prev, next)).toBe(prev)
  })

  it("keeps every unchanged row's object and takes the changed one", () => {
    const prev = [row("a", 1), row("b", 2), row("c", 3)]
    const next = [row("a", 1), row("b", 9), row("c", 3)]
    const out = shareUnchanged(prev, next)
    expect(out).not.toBe(prev)
    expect(out[0]).toBe(prev[0])
    expect(out[1]).toBe(next[1])
    expect(out[2]).toBe(prev[2])
  })

  it("follows a new order and new or removed rows", () => {
    const prev = [row("a", 1), row("b", 2)]
    const next = [row("c", 3), row("b", 2), row("a", 1)]
    const out = shareUnchanged(prev, next)
    expect(out.map((r) => r.id)).toEqual(["c", "b", "a"])
    expect(out[1]).toBe(prev[1])
    expect(out[2]).toBe(prev[0])
    expect(shareUnchanged(prev, [row("a", 1)])).toEqual([row("a", 1)])
    expect(shareUnchanged(prev, [row("a", 1)])[0]).toBe(prev[0])
  })

  it("passes the new list through with nothing to share", () => {
    const next = [row("a", 1)]
    expect(shareUnchanged(undefined, next)).toBe(next)
    expect(shareUnchanged([], next)).toBe(next)
  })
})
