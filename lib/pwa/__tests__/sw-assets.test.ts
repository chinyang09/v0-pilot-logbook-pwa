import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * The worker's reading of the files a page names (`assetsOf`). It is what says
 * a cached page can start and what is fetched with it, so a name it misses is a
 * page that dies offline — with nothing anywhere to say so.
 */
const sw = readFileSync("public/sw.js", "utf8")
const source = /const ASSET_RE = \/(.+)\/g/.exec(sw)![1]
const ASSET_RE = new RegExp(source, "g")
// The worker's own function, run as written.
const assetsOf = new Function("ASSET_RE", `${/function assetsOf\(text\) \{[\s\S]*?\n\}/.exec(sw)![0]}; return assetsOf`)(ASSET_RE) as (text: string) => string[]

describe("the files a page names", () => {
  it("includes the page's own code, under a route group's brackets", () => {
    const html = `<link rel="stylesheet" href="/_next/static/css/ab12.css" data-precedence="next"/><script src="/_next/static/chunks/webpack-16ec.js" async=""></script>
<script src="/_next/static/chunks/app/(app)/layout-c27f.js" async=""></script><script>self.__next_f.push([1,"5:I[9,[\\"9756\\",\\"static/chunks/app/(app)/briefing/page-7d86.js\\",\\"12\\",\\"static/chunks/12-9f.js\\"],\\"default\\"]"])</script>`
    expect(assetsOf(html).sort()).toEqual([
      "/_next/static/chunks/12-9f.js",
      "/_next/static/chunks/app/(app)/briefing/page-7d86.js",
      "/_next/static/chunks/app/(app)/layout-c27f.js",
      "/_next/static/chunks/webpack-16ec.js",
      "/_next/static/css/ab12.css",
    ])
  })
  it("spells a name as it is asked for", () => {
    expect(assetsOf(`"/_next/static/chunks/app/(app)/flights/%5Bid%5D/page-a3.js" "static/chunks/app/(app)/flights/[id]/page-a3.js"`)).toEqual(["/_next/static/chunks/app/(app)/flights/%5Bid%5D/page-a3.js"])
  })
  it("ends a name at the bracket, the query or the quote after it", () => {
    expect(assetsOf("@import url(/_next/static/css/a.css);")).toEqual(["/_next/static/css/a.css"])
    expect(assetsOf("url(/_next/static/css/a.css)url(/_next/static/css/b.css)")).toEqual(["/_next/static/css/a.css", "/_next/static/css/b.css"])
    expect(assetsOf("'/_next/static/chunks/a-1.js?dpl=x'")).toEqual(["/_next/static/chunks/a-1.js"])
    expect(assetsOf("/_next/static/chunks/a.js.map /_next/static/media/f.woff2")).toEqual([])
  })
})
