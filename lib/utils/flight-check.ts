/**
 * Flight details that are probably a slip (the owner, 26 Dec 2026: a stray
 * edit had made TR553 "TR533", and nothing said so — "an algo to lookout from
 * possible incorrect flight details will be great").
 *
 * Judged only by what the logbook itself makes unlikely, never by a rule of
 * thumb: over the owner's own 363 flights these say ONE thing, that one. Each
 * says what it is measured against, and is said, never changed: a fix is the
 * pilot's tap, and "It's Right" settles it for good (`checkId`).
 *
 * | kind | said when |
 * |---|---|
 * | number | the way back is not the outbound plus one, where this logbook's turnarounds are; or the number is another route's on every other flight (3 or more) |
 * | route | it leaves from somewhere the flight before it did not land: within the duty, and across rests too where this logbook never does. Said on the one whose number flies elsewhere |
 * | aircraft | a registration no other flight has, a slip away from the one flown before or after it; another aeroplane than the one brought to an outstation; or typed otherwise on every other flight |
 * | block | far from every other flight on the route (3 or more) |
 * | times | hours from its schedule, or longer on the ground between Off and Out, On and In, than anyone taxies |
 * | landing | pilot flying with no takeoff and no landing, or monitoring with one |
 * | crew | one name in both seats, or the pilot's seat and role at odds |
 * | approach | at an airport this flight did not land at; none on a leg flown, where the legs flown round it have one; one on a leg monitored, where the others have none; a runway with no L, C or R, at an airport where every other approach to that number has one |
 *
 * PURE. One pass over the list to index it, then each flight on its own.
 */

import { inFlownOrder } from "@/lib/utils/leg-order"
import type { FlightLog } from "@/types/entities/flight.types"
import { getEntryType } from "./entry-type"
import { expectedInMs, scheduledOutMs } from "./flight-day"
import { formatHHMMDisplay, hhmmToMinutes } from "./time"
import { normalizeRegistration } from "./string"

export type CheckKind = "number" | "route" | "aircraft" | "block" | "times" | "landing" | "crew" | "approach"

export interface FlightCheck {
  /** `check:<flight>:<kind>:<what is logged>`: settled for THIS value, asked again for another. */
  id: string
  flightId: string
  kind: CheckKind
  text: string
  /** The one correction the evidence names, where it names one. */
  fix: { label: string; patch: Partial<FlightLog> } | null
  /** The approach logged on a runway with no side, and the number its ends share: the pilot taps which. */
  sides?: { approachId: string; number: number }
}

export const CHECK_PREFIX = "check:"

const DUTY_GAP_MS = 8 * 3_600_000
const PAIRS_ENOUGH = 5
const OTHERS_ENOUGH = 3

const digitsOf = (n: string | undefined) => {
  const m = /^([A-Z0-9]{2}|[A-Z]{3})?0*(\d{1,4})$/.exec((n ?? "").toUpperCase().replace(/\s/g, ""))
  return m ? { airline: m[1] ?? "", n: Number(m[2]) } : null
}
const routeOf = (f: FlightLog) => (f.departureIcao && f.arrivalIcao ? `${f.departureIcao}-${f.arrivalIcao}`.toUpperCase() : "")
const dash = (r: string) => r.replace("-", "–")
const instant = (f: FlightLog, t: string | undefined) => (t && /^\d{1,2}:\d{2}/.test(t) ? Date.parse(`${f.date}T00:00:00Z`) + hhmmToMinutes(t) * 60_000 : null)
const offBlocks = (f: FlightLog) => instant(f, f.outTime) ?? scheduledOutMs(f)
const taxiMin = (a: string | undefined, b: string | undefined) => (a && b ? (hhmmToMinutes(b) - hhmmToMinutes(a) + 1440) % 1440 : null)
const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]

/** One character out, or two next to each other swapped: "9V-NCA" / "9V-NAC". */
export function oneSlipApart(a: string, b: string): boolean {
  if (a === b || a.length !== b.length) return false
  const at = [...a].flatMap((c, i) => (c === b[i] ? [] : [i]))
  return at.length === 1 || (at.length === 2 && at[1] === at[0] + 1 && a[at[0]] === b[at[1]] && a[at[1]] === b[at[0]])
}

/** The commonest of what the OTHER flights say, where all of them say it. */
function othersAll(counts: Map<string, number> | undefined, mine: string): { value: string; n: number } | null {
  if (!counts) return null
  const rest = [...counts].map(([v, n]) => [v, v === mine ? n - 1 : n] as const).filter(([, n]) => n > 0)
  return rest.length === 1 && rest[0][0] !== mine && rest[0][1] >= OTHERS_ENOUGH ? { value: rest[0][0], n: rest[0][1] } : null
}

interface Index {
  /** Flown in this order; `at` gives a flight's place. */
  order: FlightLog[]
  at: Map<string, number>
  routesOfNumber: Map<string, Map<string, number>>
  numbersOfRoute: Map<string, Map<string, number>>
  typesOfReg: Map<string, Map<string, number>>
  regs: Map<string, number>
  blocks: Map<string, number[]>
  /** The logbook's turnarounds come back on the outbound's number plus one. */
  paired: boolean
  /** Every flight leaves from where the last one landed: a pilot who logs every sector, positioning too. */
  chained: boolean
  /** An aeroplane taken out is the one brought back. */
  sameAeroplane: boolean
  /** Legs flown and not logged with the approach nearly every one round them has; legs monitored and logged with one. */
  approachOdd: Set<string>
  /** "WSSS 20" → how many approaches there were logged with a side, and how many without. */
  sided: Map<string, { sided: number; bare: number }>
}

const bump = (m: Map<string, Map<string, number>>, k: string, v: string) => {
  const c = m.get(k) ?? new Map<string, number>()
  c.set(v, (c.get(v) ?? 0) + 1)
  m.set(k, c)
}

/** "20", "20L", "RWY 20L": the number and the side. */
const RUNWAY = /^(\d{1,2})([LCR]?)$/
/** Where an approach was flown, by the runway's number alone. */
function runwayOf(a: FlightLog["approaches"][number], f: FlightLog): { at: string; key: string; side: string } | null {
  const m = RUNWAY.exec((a.runway ?? "").toUpperCase().replace(/^(RWY|RW)/, "").trim())
  const at = (a.airport || f.arrivalIcao || "").toUpperCase()
  return m && at ? { at, key: `${at} ${Number(m[1])}`, side: m[2] } : null
}

const blockOf = (f: FlightLog) => (f.outTime && f.inTime ? (taxiMin(f.outTime, f.inTime) ?? 0) : 0)

function turnaround(a: FlightLog | undefined, b: FlightLog | undefined): boolean {
  if (!a || !b || !routeOf(a) || a.departureIcao === a.arrivalIcao) return false
  if (a.departureIcao !== b.arrivalIcao || a.arrivalIcao !== b.departureIcao) return false
  const [inAt, outAt] = [expectedInMs(a), offBlocks(b)]
  return inAt !== null && outAt !== null && outAt >= inAt && outAt - inAt < 36 * 3_600_000
}

/** Out and straight back, within a duty: the aeroplane waits for its crew. */
function quickTurn(a: FlightLog | undefined, b: FlightLog | undefined): b is FlightLog {
  return turnaround(a, b) && offBlocks(b!)! - expectedInMs(a!)! < 4 * 3_600_000
}

/** How many legs round one say what this logbook does, half before and half after where there are. */
const HABIT_LEGS = 20
const HABIT = 0.85

/**
 * A habit changes: the owner logs an approach on every leg flown since March
 * 2026 and on none before. So it is read off the legs round each one. The last
 * leg flown is still being finished.
 */
function approachesOutOfHabit(order: readonly FlightLog[]): Set<string> {
  const odd = new Set<string>()
  const flown = order.filter((f) => getEntryType(f) === "flight" && f.outTime && f.inTime && f.departureIcao !== f.arrivalIcao)
  const last = flown[flown.length - 1]?.id
  for (const pf of [true, false]) {
    const legs = flown.filter((f) => !!f.pilotFlying === pf)
    legs.forEach((f, i) => {
      if (((f.approaches?.length ?? 0) > 0) === pf || f.id === last) return
      const from = Math.max(0, Math.min(i - HABIT_LEGS / 2, legs.length - 1 - HABIT_LEGS))
      const round = legs.slice(from, from + HABIT_LEGS + 1).filter((x) => x !== f)
      if (round.length >= HABIT_LEGS / 2 && round.filter((x) => ((x.approaches?.length ?? 0) > 0) === pf).length / round.length >= HABIT) odd.add(f.id)
    })
  }
  return odd
}

export function indexFlights(flights: readonly FlightLog[]): Index {
  const inTime = flights
    .filter((f) => f.deletedAt == null && getEntryType(f) !== "simulator")
    .map((f) => ({ f, ms: offBlocks(f) ?? Date.parse(`${f.date}T12:00:00Z`) }))
    .sort((a, b) => a.ms - b.ms)
    .map((x) => x.f)
  const order = inFlownOrder(inTime, (f) => f)
  const ix: Index = { order, at: new Map(order.map((f, i) => [f.id, i])), routesOfNumber: new Map(), numbersOfRoute: new Map(), typesOfReg: new Map(), regs: new Map(), blocks: new Map(), paired: false, chained: false, sameAeroplane: false, approachOdd: approachesOutOfHabit(order), sided: new Map() }
  let pairs = 0
  let plusOne = 0
  let links = 0
  let joined = 0
  let turns = 0
  let kept = 0
  order.forEach((f, i) => {
    const route = routeOf(f)
    const number = digitsOf(f.flightNumber)
    if (route && number) {
      bump(ix.routesOfNumber, String(number.n), route)
      bump(ix.numbersOfRoute, route, String(number.n))
    }
    const reg = f.aircraftReg ? normalizeRegistration(f.aircraftReg) : ""
    if (reg) {
      ix.regs.set(reg, (ix.regs.get(reg) ?? 0) + 1)
      if (f.aircraftType) bump(ix.typesOfReg, reg, f.aircraftType.toUpperCase())
    }
    for (const a of f.approaches ?? []) {
      const r = runwayOf(a, f)
      if (!r) continue
      const c = ix.sided.get(r.key) ?? { sided: 0, bare: 0 }
      c[r.side ? "sided" : "bare"]++
      ix.sided.set(r.key, c)
    }
    const block = blockOf(f)
    if (route && block > 0) ix.blocks.set(route, [...(ix.blocks.get(route) ?? []), block])
    const back = order[i + 1]
    const [out, ret] = [number, digitsOf(back?.flightNumber)]
    if (back?.departureIcao && f.arrivalIcao) {
      links++
      if (back.departureIcao === f.arrivalIcao) joined++
    }
    if (quickTurn(f, back) && f.aircraftReg && back.aircraftReg) {
      turns++
      if (normalizeRegistration(back.aircraftReg) === reg) kept++
    }
    // Counted off the outbound end only: the way back and the next day's way out are reverse routes too.
    if (out && ret && turnaround(f, back) && out.n % 2 === 0) {
      pairs++
      if (ret.n === out.n + 1) plusOne++
    }
  })
  ix.paired = pairs >= PAIRS_ENOUGH && plusOne / pairs >= 0.9
  ix.chained = links >= 20 && joined / links >= 0.97
  ix.sameAeroplane = turns >= PAIRS_ENOUGH && kept / turns >= 0.9
  return ix
}

function numberCheck(f: FlightLog, ix: Index): Omit<FlightCheck, "id" | "flightId" | "kind"> | null {
  const mine = digitsOf(f.flightNumber)
  if (!mine) return null
  const route = routeOf(f)
  const i = ix.at.get(f.id)!
  const [before, after] = [ix.order[i - 1], ix.order[i + 1]]
  const known = (n: number, r: string) => (ix.numbersOfRoute.get(r)?.get(String(n)) ?? 0) > 0
  const name = (n: number) => `${mine.airline}${n}`
  if (ix.paired) {
    const out = turnaround(before, f) ? digitsOf(before.flightNumber) : null
    // The way back, unless it is the outbound that nobody else has: a number flown on its route elsewhere is the right one.
    if (out && out.n % 2 === 0 && mine.n !== out.n + 1 && !((ix.numbersOfRoute.get(route)?.get(String(mine.n)) ?? 0) > 1 && !((ix.numbersOfRoute.get(routeOf(before))?.get(String(out.n)) ?? 0) > 1))) {
      return { text: `The return of ${before.flightNumber} is ${name(out.n + 1)}`, fix: { label: `Use ${name(out.n + 1)}`, patch: { flightNumber: name(out.n + 1) } } }
    }
    const ret = turnaround(f, after) ? digitsOf(after.flightNumber) : null
    if (ret && ret.n % 2 === 1 && mine.n !== ret.n - 1 && (ix.numbersOfRoute.get(routeOf(after))?.get(String(ret.n)) ?? 0) > 1 && (ix.numbersOfRoute.get(route)?.get(String(mine.n)) ?? 0) <= 1) {
      return { text: `${after.flightNumber} is the return of ${name(ret.n - 1)}`, fix: { label: `Use ${name(ret.n - 1)}`, patch: { flightNumber: name(ret.n - 1) } } }
    }
  }
  const other = route ? othersAll(ix.routesOfNumber.get(String(mine.n)), route) : null
  if (other && !known(mine.n + 1, route.split("-").reverse().join("-"))) return { text: `${f.flightNumber} is ${dash(other.value)} on your other ${other.n} flights`, fix: null }
  return null
}

/** What looks wrong with one flight. `ix`: the whole logbook with this flight in it as it stands. */
export function checkFlight(f: FlightLog, ix: Index): FlightCheck[] {
  const i = ix.at.get(f.id)
  if (i === undefined) return []
  const out: FlightCheck[] = []
  const add = (kind: CheckKind, logged: string, text: string, fix: FlightCheck["fix"] = null) =>
    out.push({ id: `${CHECK_PREFIX}${f.id}:${kind}:${logged.replace(/\s+/g, "")}`, flightId: f.id, kind, text, fix })
  const operated = getEntryType(f) === "flight"
  const flown = operated && !!f.outTime && !!f.inTime
  const [before, after] = [ix.order[i - 1], ix.order[i + 1]]

  const n = numberCheck(f, ix)
  if (n) add("number", f.flightNumber, n.text, n.fix)

  // The chain. After a diversion the next leg leaves from where it landed, as the logbook has it.
  const off = offBlocks(f)
  const broken = (a: FlightLog | undefined, b: FlightLog | undefined) => {
    if (!a?.arrivalIcao || !b?.departureIcao || a.arrivalIcao.toUpperCase() === b.departureIcao.toUpperCase()) return false
    const [l, o] = [expectedInMs(a), offBlocks(b)]
    return l !== null && o !== null && (ix.chained || o - l < DUTY_GAP_MS)
  }
  /** The other flights under this number have the end that would close the gap. */
  const elsewhere = (x: FlightLog, end: 0 | 1, icao: string) => {
    const no = digitsOf(x.flightNumber)
    const mine = routeOf(x)
    return !!no && [...(ix.routesOfNumber.get(String(no.n))?.keys() ?? [])].some((r) => r !== mine && r.split("-")[end] === icao.toUpperCase())
  }
  // The number has said which airport is wrong already.
  const known = !!n && !n.fix
  if (!known && broken(f, after) && elsewhere(f, 1, after.departureIcao)) add("route", `${f.arrivalIcao}>${after.departureIcao}`, `${after.flightNumber || "The next flight"} leaves from ${after.departureIcao}`)
  else if (!known && broken(before, f) && !elsewhere(before, 1, f.departureIcao)) add("route", `${before.arrivalIcao}-${f.departureIcao}`, `${before.flightNumber || "The flight before it"} landed at ${before.arrivalIcao}`)

  const reg = f.aircraftReg ? normalizeRegistration(f.aircraftReg) : ""
  if (reg) {
    const near = [before, after].find((o) => o?.aircraftReg && ix.regs.get(reg) === 1 && Math.abs((offBlocks(o) ?? 0) - (off ?? 0)) < 86_400_000 && oneSlipApart(reg, normalizeRegistration(o.aircraftReg)))
    if (near) add("aircraft", reg, `${near.flightNumber || "The flight beside it"} is on ${near.aircraftReg}`, { label: `Use ${near.aircraftReg}`, patch: { aircraftReg: near.aircraftReg, aircraftType: near.aircraftType } })
    else if (ix.sameAeroplane && quickTurn(before, f) && before.aircraftReg && normalizeRegistration(before.aircraftReg) !== reg && !(ix.regs.get(normalizeRegistration(before.aircraftReg)) === 1 && oneSlipApart(reg, normalizeRegistration(before.aircraftReg)))) {
      add("aircraft", reg, `${before.flightNumber || "The flight out"} was on ${before.aircraftReg}`)
    } else {
      const type = f.aircraftType ? othersAll(ix.typesOfReg.get(reg), f.aircraftType.toUpperCase()) : null
      if (type) add("aircraft", `${reg}/${f.aircraftType}`, `${f.aircraftReg} is ${type.value} on your other ${type.n} flights`, { label: `Use ${type.value}`, patch: { aircraftType: type.value } })
    }
  }

  if (flown) {
    const block = blockOf(f)
    const rest = [...(ix.blocks.get(routeOf(f)) ?? [])]
    const own = rest.indexOf(block)
    if (own >= 0) rest.splice(own, 1)
    if (rest.length >= OTHERS_ENOUGH && f.departureIcao !== f.arrivalIcao && !f.diversion) {
      const usual = median(rest)
      if (Math.abs(block - usual) > Math.max(40, usual * 0.25)) add("block", `${f.outTime}-${f.inTime}`, `Block ${formatHHMMDisplay(toHhmm(block))}. Your other ${rest.length} are about ${formatHHMMDisplay(toHhmm(usual))}`)
    }
    const sched = scheduledOutMs(f)
    const out1 = instant(f, f.outTime)
    const taxiOut = taxiMin(f.outTime, f.offTime)
    const taxiIn = taxiMin(f.onTime, f.inTime)
    if (taxiOut !== null && taxiOut > 90) add("times", `${f.outTime}-${f.offTime}`, `${toHhmm(taxiOut)} from Out to Off`)
    else if (taxiIn !== null && taxiIn > 60) add("times", `${f.onTime}-${f.inTime}`, `${toHhmm(taxiIn)} from On to In`)
    else if (sched !== null && out1 !== null && (out1 - sched < -90 * 60_000 || out1 - sched > 10 * 3_600_000)) {
      const m = Math.round(Math.abs(out1 - sched) / 60_000)
      add("times", `${f.scheduledOut}-${f.outTime}`, `Out ${toHhmm(m)} ${out1 < sched ? "before" : "after"} its schedule`)
    }

    const ups = (f.dayTakeoffs ?? 0) + (f.nightTakeoffs ?? 0)
    const downs = (f.dayLandings ?? 0) + (f.nightLandings ?? 0)
    if (f.pilotFlying && ups + downs === 0) add("landing", "PF/0", "Pilot flying, with no takeoff or landing")
    else if (f.pilotFlying && (ups === 0 || downs === 0)) add("landing", `PF/${ups}/${downs}`, `Pilot flying, with ${ups === 0 ? "a landing and no takeoff" : "a takeoff and no landing"}`)
    else if (!f.pilotFlying && ups + downs > 0) add("landing", `PM/${ups}/${downs}`, `Pilot monitoring, with ${downs ? "a landing" : "a takeoff"} logged`)

    const [pic, sic] = [f.picName?.trim().toLowerCase(), f.sicName?.trim().toLowerCase()]
    if (pic && pic === sic) add("crew", pic, `${f.picName === "Self" ? "You are" : `${f.picName} is`} in both seats`)
    else if (pic === "self" && (f.pilotRole === "SIC" || f.pilotRole === "PICUS")) add("crew", `pic/${f.pilotRole}`, "You are in the PIC seat, and not logged as PIC")
    else if (sic === "self" && f.pilotRole === "PIC") add("crew", "sic/PIC", "You are in the co-pilot's seat, and logged as PIC")

    const astray = f.approaches?.find((a) => a.airport && f.arrivalIcao && a.airport.toUpperCase() !== f.arrivalIcao.toUpperCase())
    if (ix.approachOdd.has(f.id)) add("approach", f.pilotFlying ? "PF/none" : `PM/${f.approaches.length}`, f.pilotFlying ? "Pilot flying, with no approach logged" : "Pilot monitoring, with an approach logged")
    if (astray) add("approach", astray.airport!, `The ${astray.type} is at ${astray.airport}`, { label: `Use ${f.arrivalIcao}`, patch: { approaches: f.approaches.map((a) => (a === astray ? { ...a, airport: f.arrivalIcao } : a)) } })
    const sideless = f.approaches?.map((a) => ({ a, r: runwayOf(a, f) })).find(({ r }) => {
      const c = r && !r.side ? ix.sided.get(r.key) : null
      return !!c && c.bare === 1 && c.sided >= OTHERS_ENOUGH
    })
    if (sideless && !astray) {
      add("approach", `${sideless.r!.at}/${sideless.a.runway}`, `Runway ${sideless.a.runway} at ${sideless.r!.at}, with no L, C or R`)
      out[out.length - 1].sides = { approachId: sideless.a.id, number: parseInt(sideless.r!.key.split(" ")[1], 10) }
    }
  }
  return out
}

const toHhmm = (m: number) => `${Math.floor(m / 60)}:${String(Math.round(m) % 60).padStart(2, "0")}`

/** Every flight's, newest first, less what the pilot has said is right. */
export function checkLogbook(flights: readonly FlightLog[], settled: ReadonlySet<string>): FlightCheck[] {
  const ix = indexFlights(flights)
  return ix.order.flatMap((f) => checkFlight(f, ix)).filter((c) => !settled.has(c.id)).reverse()
}
