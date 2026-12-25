/**
 * Writes public/airlines.min.json — the world's airlines as [name, IATA,
 * ICAO], from Wikidata (CC0). Run by hand: `node scripts/update-airlines.mjs`
 * (behind a proxy: NODE_USE_ENV_PROXY=1), then bump `AIRLINES_VERSION`.
 *
 * It was fetched live from the flight tracker, whose list went away without a
 * word (found 25 Dec 2026: 404), and with it the designator a flight's tracked
 * times are asked by on any device that had not kept a copy.
 *
 * Current designators only (no end date, airline not dissolved). Where several
 * airlines hold one IATA code — a cargo arm, a subsidiary — it goes to the one
 * far better known (twice the Wikipedia editions), else to none of them; an
 * ICAO designator names one airline.
 */
import { writeFileSync } from "node:fs"

/** Which of an airline's own designators, or of two as well known, the code means. */
const MAIN = { BA: "BAW", PD: "POE", X3: "TUI", VZ: "TVJ", ZG: "TZP" }

const QUERY = `SELECT ?a ?aLabel ?iata ?icao ?n WHERE {
  ?a p:P230 ?s . ?s ps:P230 ?icao ; wikibase:rank ?rk . FILTER(?rk != wikibase:DeprecatedRank)
  FILTER NOT EXISTS { ?s pq:P582 ?e } FILTER NOT EXISTS { ?a wdt:P576 ?x }
  OPTIONAL { ?a p:P229 ?t . ?t ps:P229 ?iata ; wikibase:rank ?rt . FILTER(?rt != wikibase:DeprecatedRank) FILTER NOT EXISTS { ?t pq:P582 ?e2 } }
  ?a wikibase:sitelinks ?n . SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" } }`

const res = await fetch(`https://query.wikidata.org/sparql?query=${encodeURIComponent(QUERY)}`, { headers: { Accept: "application/sparql-results+json", "User-Agent": "airline-list/1.0" } })
if (!res.ok) throw new Error(`Wikidata answered ${res.status}`)
const seen = new Map()
for (const b of (await res.json()).results.bindings) {
  const row = { name: (b.aLabel?.value ?? "").trim(), iata: (b.iata?.value ?? "").toUpperCase(), icao: b.icao.value.toUpperCase(), n: Number(b.n.value) }
  if (!row.name || /^Q\d+$/.test(row.name) || !/^[A-Z]{3}$/.test(row.icao)) continue
  if (!/^[A-Z0-9]{2}$/.test(row.iata)) row.iata = ""
  const held = seen.get(row.icao)
  if (!held || row.n > held.n || (row.n === held.n && !held.iata && row.iata)) seen.set(row.icao, row)
}
const byIata = Map.groupBy([...seen.values()].filter((r) => r.iata), (r) => r.iata)
for (const rows of byIata.values()) {
  rows.sort((a, b) => b.n - a.n)
  const main = rows.findIndex((r) => r.icao === MAIN[r.iata])
  if (main > 0) rows.unshift(...rows.splice(main, 1))
  const clear = main >= 0 || !rows[1] || rows[0].n >= rows[1].n * 2
  rows.forEach((r, i) => {
    if (i > 0 || !clear) r.iata = ""
  })
}
// One row a name: an airline's second designator would answer for it without its code.
const coded = new Set([...seen.values()].filter((r) => r.iata).map((r) => r.name))
const out = [...seen.values()].filter((r) => r.iata || !coded.has(r.name)).sort((a, b) => a.name.localeCompare(b.name, "en")).map((r) => [r.name, r.iata, r.icao])
if (out.length < 1000) throw new Error(`Only ${out.length} airlines: not written`)
writeFileSync("public/airlines.min.json", JSON.stringify(out))
console.log(`${out.length} airlines, ${out.filter((r) => r[1]).length} with an IATA code`)
