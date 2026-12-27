/**
 * Brings `public/airports.min.json` up to date with OurAirports (public
 * domain), for the airports an airline flies to.
 *
 *   curl -L -o airports.csv https://davidmegginson.github.io/ourairports-data/airports.csv
 *   curl -L -o regions.csv  https://davidmegginson.github.io/ourairports-data/regions.csv
 *   node scripts/update-airports.mjs airports.csv regions.csv
 *
 * Then bump `AIRPORT_DATA_VERSION` (lib/db/stores/reference/airport-seed.ts),
 * or no installed app reads the new file.
 *
 * | | Done |
 * |---|---|
 * | an airline airport we lack | added — a new field, or an old one under a new ICAO code (Semarang WARS → WAHS) |
 * | one that has MOVED (more than 5 km from where we had it) | its position, name and elevation; Medan was still at Polonia, closed in 2013 |
 * | a name | theirs: ours were years old (Hong Kong was "Chek Lap Kok International", Lisbon still "Portela") |
 * | an IATA code now carried by another row | taken off the old row, which stays for the flights logged against it, named "(now WAHS)" |
 * | "Badaruddin Ii" | "II" |
 * | a time zone that is not the one its position is in | corrected |
 *
 * Everything else is left as it is: cities and small fields are ours.
 * A code that moved between two airports on a DATE (`IATA_REASSIGNMENTS`,
 * VTZ) is never touched here.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { find } from "geo-tz"

const FILE = "public/airports.min.json"
const MOVED_KM = 5
const SAME_CITY_KM = 60
/** Too new for the time zone data of the phones in use; their old zone reads the same half the year. */
const TOO_NEW = new Set(["America/Coyhaique"])

const [, , airportsCsv, regionsCsv] = process.argv
if (!airportsCsv || !regionsCsv) throw new Error("usage: node scripts/update-airports.mjs airports.csv regions.csv")

function csv(path) {
  const text = readFileSync(path, "utf8")
  const rows = []
  let row = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') cell += text[++i]
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === "," || c === "\n") {
      row.push(cell.replace(/\r$/, ""))
      cell = ""
      if (c === "\n") {
        rows.push(row)
        row = []
      }
    } else cell += c
  }
  const [head, ...body] = rows
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])))
}

/** Names are kept without accents, as the rest of the file is: "Phu Quoc" is what is typed to find it. */
const plain = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ıİđĐłŁøØðæß–]/g, (c) => ({ ı: "i", İ: "I", đ: "d", Đ: "D", ł: "l", Ł: "L", ø: "o", Ø: "O", ð: "d", æ: "ae", ß: "ss", "–": "-" })[c])
    // A name given again in Arabic after the Latin one.
    .replace(/\s*-?\s*[\u0600-\u06ff][\u0600-\u06ff\s]*$/, "")
    .replace(/\s+/g, " ")
    .trim()

const rad = (d) => (d * Math.PI) / 180
function km(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)))
}
/** The airport's name today: not the air base it shares ("/ Clark Air Base"), nor a note in brackets. */
const nameOf = (r) => plain(r.name.replace(/\s+\/\s.*$/, "").replace(/\s*\([^)]*\)$/, "") || r.name)
const cityOf = (r) => plain(r.municipality.replace(/\s*\(.*$/, "") || r.municipality)
const offsets = (tz) =>
  ["2026-01-15", "2026-07-15"]
    .map((d) => new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date(d)).find((p) => p.type === "timeZoneName").value)
    .join()

const ours = JSON.parse(readFileSync(FILE, "utf8"))
const regions = new Map(csv(regionsCsv).map((r) => [r.code, r.name]))
const reassigned = new Set([...readFileSync("lib/airports/code-changes.ts", "utf8").matchAll(/iata: "([A-Z]{3})"/g)].map((m) => m[1]))
const holder = new Map(Object.values(ours).filter((a) => a.iata).map((a) => [a.iata, a.icao]))
const log = { added: [], moved: [], named: [], recoded: [], zoned: [] }

for (const r of csv(airportsCsv)) {
  if (r.scheduled_service !== "yes" || !/^(large|medium)_airport$/.test(r.type)) continue
  const icao = r.icao_code || r.ident
  // "XXXX" is the source's own joke: North Pole Santa Airport.
  if (!/^[A-Z]{4}$/.test(icao) || icao === "XXXX") continue
  const at = { lat: Number(r.latitude_deg), lon: Number(r.longitude_deg) }
  const mine = ours[icao]
  const iata = /^[A-Z]{3}$/.test(r.iata_code) && !reassigned.has(r.iata_code) ? r.iata_code : ""
  const before = iata && holder.get(iata) !== icao ? ours[holder.get(iata)] : undefined
  if (!mine) {
    ours[icao] = {
      icao,
      iata,
      name: nameOf(r),
      city: before && km(before, at) < SAME_CITY_KM && before.city ? before.city.replace(/-[^-]*Island$/, "") : cityOf(r),
      state: plain(regions.get(r.iso_region) ?? ""),
      country: r.iso_country,
      elevation: Math.round(Number(r.elevation_ft) || 0),
      ...at,
      tz: find(at.lat, at.lon)[0],
    }
    log.added.push(`${icao} ${iata} ${ours[icao].name} · ${ours[icao].city}`)
  } else if (km(mine, at) > MOVED_KM) {
    // Another place altogether under this code: its city too.
    if (km(mine, at) > SAME_CITY_KM) Object.assign(mine, { city: cityOf(r), state: plain(regions.get(r.iso_region) ?? "") })
    log.moved.push(`${icao} ${Math.round(km(mine, at))}km ${mine.name} → ${r.name}`)
    Object.assign(mine, { name: nameOf(r), elevation: Math.round(Number(r.elevation_ft) || 0), ...at })
  }
  if (mine && mine.name !== nameOf(r)) {
    log.named.push(`${icao} ${mine.name} → ${nameOf(r)}`)
    mine.name = nameOf(r)
  }
  if (iata && ours[icao].iata !== iata) {
    log.recoded.push(`${icao} ${ours[icao].iata || "—"} → ${iata}`)
    ours[icao].iata = iata
  }
  if (before) {
    before.iata = ""
    if (km(before, at) < SAME_CITY_KM && !/\(now /.test(before.name)) before.name = `${before.name} (now ${icao})`
    log.recoded.push(`${before.icao} gives ${iata} to ${icao}`)
  }
  if (iata) holder.set(iata, icao)
}

for (const a of Object.values(ours)) {
  a.name = a.name.replace(/\bIi(i?)\b/g, (_, more) => (more ? "III" : "II"))
  const zones = find(a.lat, a.lon)
  if (!zones.length || TOO_NEW.has(zones[0]) || zones.some((z) => offsets(z) === offsets(a.tz))) continue
  log.zoned.push(`${a.icao} ${a.tz} → ${zones[0]}`)
  a.tz = zones[0]
}

writeFileSync(FILE, JSON.stringify(Object.fromEntries(Object.entries(ours).sort(([a], [b]) => (a < b ? -1 : 1)))))
for (const [k, v] of Object.entries(log)) console.log(`\n${k} ${v.length}\n  ${v.join("\n  ")}`)
