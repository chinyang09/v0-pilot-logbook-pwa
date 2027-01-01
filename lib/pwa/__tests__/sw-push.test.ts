import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/** The worker's `push` handler, run as written: what the pilot is shown however the message came. */
const handler = /self\.addEventListener\("push", (\(event\) => \{[\s\S]*?\n\})\)/.exec(readFileSync("public/sw.js", "utf8"))![1]
const shown = (event: object) => {
  let out: { title: string; body: string; tag: string } | null = null
  const self = { registration: { showNotification: (title: string, o: { body: string; tag: string }) => (out = { title, body: o.body, tag: o.tag }) } }
  new Function("self", `return ${handler}`)(self)({ waitUntil: () => {}, ...event })
  return out
}
const words = { title: "TR508 · aircraft not landed", body: "TR507 lands about 1552Z.", tag: "t" }

describe("a push, as it is shown", () => {
  it("says its own words, sent plain or declaratively", () => {
    expect(shown({ data: { json: () => words } })).toEqual(words)
    expect(shown({ data: null, notification: words })).toEqual(words)
  })
  it("is never nothing: an unreadable one still shows", () => {
    expect(shown({ data: { json: () => JSON.parse("x") } })).toMatchObject({ title: "OOOI" })
  })
})
