/** Signing by link, end to end on the in-memory store: what a link lets a stranger do, and what it never does. */

import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Db, MongoClient } from "mongodb"
import { FakeDb, fakeClient } from "@/lib/sync/server/__tests__/fake-mongo"
import { SIGN_REQUESTS, cancelSignRequest, createSignRequest, listSignRequests, openSignRequest, settleFlight, submitSignRequest } from "../server"
import { FOLLOWS, amendedEntry, amendmentPatch, changeLines, movedSince, readChanges } from "../amend"
import { isSignPath, signPath, tokenOf } from "../public-path"
import { figuresToSign } from "@/lib/utils/signed-figures"
import { MAX_TRIES, cleanLine, entryOf, licenceProblem, normalizeCheck, readSignature, signingMessage } from "../rules"
import type { NewSignRequest, OpenAnswer, SignRequest } from "../types"
import { isWatching, newsOf } from "../client"

vi.mock("@/lib/db/user-db", () => ({ userDb: {} }))
vi.mock("@/lib/sync", () => ({ syncService: {} }))

const USER = "pilot-1"
const session = { userId: USER, callsign: "TEST" }
let mem: FakeDb
let db: Db
const client = fakeClient as unknown as MongoClient

const flight = (id: string, over: Record<string, unknown> = {}) => ({
  id, userId: USER, serverSeq: 5, date: "2026-12-20", flightNumber: `TR${id}`, departureIcao: "WSSS", arrivalIcao: "VTCC",
  aircraftReg: "9V-NCA", aircraftType: "A21N", outTime: "07:53", offTime: "08:05", onTime: "10:01", inTime: "10:07",
  blockTime: "02:14", picusTime: "02:14", nightTime: "00:00", picId: "cap", picName: "WONG SENG", sicName: "Self", pilotFlying: true, pilotRole: "PICUS",
  dayTakeoffs: 1, dayLandings: 1, remarks: "PRIVATE THOUGHTS", entryType: "flight", isLocked: false, deletedAt: null, ...over,
})
const line = Array.from({ length: 30 }, (_, i) => ({ x: i / 29, y: (i % 5) / 4, timestamp: i }))
const signature = { strokes: [{ points: line, startTime: 0 }], bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, aspectRatio: 3 }

beforeEach(() => {
  mem = new FakeDb()
  db = mem as unknown as Db
  mem.collection("counters").docs.push({ _id: USER, seq: 9, backfillState: "done" })
  mem.collection("flights").docs.push(
    ...[flight("1"), flight("2", { date: "2026-12-21" }), flight("9", { picName: "SOMEONE ELSE" }), flight("s", { signature: { strokes: [] } }), flight("l", { isLocked: true }), flight("ahead", { outTime: "", inTime: "" })].map((f) => ({ _id: `f${f.id}`, ...f })),
    { _id: "other", ...flight("other"), userId: "pilot-2" },
  )
  mem.collection("personnel").docs.push(
    { _id: "p1", id: "me", userId: USER, name: "Ann Pilot", isMe: true, deletedAt: null, serverSeq: 1 },
    { _id: "p2", id: "cap", userId: USER, name: "WONG SENG", crewId: "4021", deletedAt: null, serverSeq: 2 },
  )
})

const make = async (flightIds: string[], signer: Record<string, unknown> = { personId: "cap", name: "WONG SENG", role: "pic" }) => {
  const r = await createSignRequest(client, db, session, { flightIds, signer })
  if ("error" in r) throw new Error(r.error)
  return r
}
const opened = async (m: NewSignRequest, check = m.check.value) => (await openSignRequest(db, { token: m.token, check })) as Extract<OpenAnswer, { state: "open" }>
const submit = (body: Record<string, unknown>) => submitSignRequest(client, db, body, "UA")
const stored = (id: string) => mem.collection("flights").docs.find((d) => d.id === id)!
const signAll = async (m: NewSignRequest, over: Record<string, unknown> = {}) => {
  const o = await opened(m)
  return submit({ token: m.token, check: m.check.value, name: "Wong Seng Loong", licence: "SG-12345", signature, sign: o.entries.map((e) => ({ id: e.id, digest: e.digest })), notes: [], ...over })
}

describe("a link", () => {
  it("goes out for what is flown and unsigned, of this pilot's, and nothing else", async () => {
    const m = await make(["1", "2", "s", "l", "ahead", "other"])
    expect(m.request.flightIds).toEqual(["1", "2"])
    expect(m.left).toBe(4)
    expect(m.check).toEqual({ kind: "staff", value: "4021" })
    expect(await createSignRequest(client, db, session, { flightIds: ["other"], signer: { name: "X Y" } })).toHaveProperty("error")
  })

  it("is kept as a hash: neither its secret nor the staff number is in the store", async () => {
    const m = await make(["1"])
    const row = JSON.stringify(mem.collection(SIGN_REQUESTS).docs)
    expect(row).not.toContain(m.token)
    expect(row).not.toContain("4021")
  })

  it("takes a code sent apart where the card has no staff number", async () => {
    const m = await make(["9"], { name: "SOMEONE ELSE", role: "pic" })
    expect(m.check.kind).toBe("code")
    expect(m.check.value).toMatch(/^\d{6}$/)
    expect((await opened(m)).state).toBe("open")
  })

  it("asks for the staff number, saying only whose logbook it is", async () => {
    const m = await make(["1"])
    expect(await openSignRequest(db, { token: m.token })).toEqual({ state: "check", kind: "staff", pilot: "Ann Pilot" })
    expect((await opened(m, " 0-4021 ")).state).toBe("open")
  })

  it("locks after five wrong ones, the right one included after that; a right one starts the count again", async () => {
    const m = await make(["1"])
    expect(await openSignRequest(db, { token: m.token, check: "1111" })).toMatchObject({ state: "check", left: MAX_TRIES - 1 })
    expect((await opened(m)).state).toBe("open")
    for (let i = 0; i < MAX_TRIES - 1; i++) expect((await openSignRequest(db, { token: m.token, check: "1111" })).state).toBe("check")
    expect(await openSignRequest(db, { token: m.token, check: "1111" })).toEqual({ state: "closed", why: "locked" })
    expect(await openSignRequest(db, { token: m.token, check: "4021" })).toEqual({ state: "closed", why: "locked" })
    expect((await listSignRequests(db, USER))[0].state).toBe("locked")
  })

  it("is nothing without its secret, past its date, or once taken back", async () => {
    const m = await make(["1"])
    for (const token of [undefined, "", "x".repeat(32), { $ne: null }, m.request.id]) expect(await openSignRequest(db, { token, check: "4021" })).toEqual({ state: "closed", why: "unknown" })
    const row = mem.collection(SIGN_REQUESTS).docs[0]
    const good = row.expiresAt
    row.expiresAt = new Date(Date.now() - 1)
    expect(await openSignRequest(db, { token: m.token, check: "4021" })).toEqual({ state: "closed", why: "expired" })
    row.expiresAt = good
    await cancelSignRequest(db, "pilot-2", m.request.id)
    expect((await opened(m)).state).toBe("open")
    await cancelSignRequest(db, USER, m.request.id)
    expect(await openSignRequest(db, { token: m.token, check: "4021" })).toEqual({ state: "closed", why: "cancelled" })
  })

  it("gives way to a newer one that covers it, not to one that does not", async () => {
    const both = await make(["1", "2"])
    const one = await make(["1"])
    expect((await opened(both)).state).toBe("open")
    const again = await make(["1", "2"])
    expect(await openSignRequest(db, { token: both.token, check: "4021" })).toEqual({ state: "closed", why: "replaced" })
    expect(await openSignRequest(db, { token: one.token, check: "4021" })).toEqual({ state: "closed", why: "replaced" })
    expect((await opened(again)).entries).toHaveLength(2)
  })
})

describe("what the signer sees", () => {
  it("is the flight in full, by the pilot's own name, without their remarks", async () => {
    const o = await opened(await make(["2", "1"]))
    expect(o.entries.map((e) => e.id)).toEqual(["1", "2"])
    expect(o.entries[0]).toMatchObject({ flightNumber: "TR1", from: "WSSS", to: "VTCC", out: "07:53", in: "10:07", block: "2:14", pic: "WONG SENG", sic: "Ann Pilot", flying: true, capacity: "PIC U/S", capacityTime: "2:14", dayLandings: 1 })
    expect(JSON.stringify(o)).not.toContain("PRIVATE")
    expect(JSON.stringify(o)).not.toContain("4021")
  })
})

describe("signing", () => {
  it("puts the signature on each flight with the figures shown, in sequence for every device", async () => {
    const m = await make(["1", "2"])
    expect(await signAll(m)).toEqual({ state: "done", signed: 2, amended: 0, returned: 0 })
    const f = stored("1")
    expect(f.signature).toMatchObject({ signerName: "Wong Seng Loong", signerLicenseNumber: "SG-12345", signerRole: "pic", signerId: "cap", link: m.request.id, certified: { outTime: "07:53", picusTime: "02:14" } })
    expect(f.serverSeq as number).toBeGreaterThan(9)
    expect(f.remarks).toBe("PRIVATE THOUGHTS")
    expect(stored("9").signature ?? null).toBeNull()
    expect((await listSignRequests(db, USER))[0]).toMatchObject({ state: "signed", signedIds: ["1", "2"] })
    // Opened again: nothing left to see.
    expect((await opened(m)).entries).toEqual([])
  })

  it("fills a blank licence number on their card, and writes over none", async () => {
    await signAll(await make(["1"]))
    const card = () => mem.collection("personnel").docs.find((d) => d.id === "cap")!
    expect(card().licenceNumber).toBe("SG-12345")
    await signAll(await make(["2"]), { licence: "SG-99999" })
    expect(card().licenceNumber).toBe("SG-12345")
  })

  it("needs a name, a licence number and a drawing", async () => {
    const m = await make(["1"])
    expect(await signAll(m, { licence: "" })).toEqual({ state: "invalid", reason: "Add your licence number" })
    expect(await signAll(m, { licence: "none" })).toEqual({ state: "invalid", reason: "Check your licence number" })
    expect(await signAll(m, { name: " " })).toEqual({ state: "invalid", reason: "Add your name" })
    expect(await signAll(m, { signature: null })).toEqual({ state: "invalid", reason: "Sign on the screen" })
    expect(stored("1").signature ?? null).toBeNull()
  })

  it("signs only what was read: a flight corrected meanwhile is shown again", async () => {
    const m = await make(["1"])
    const o = await opened(m)
    stored("1").outTime = "07:55"
    const sign = o.entries.map((e) => ({ id: e.id, digest: e.digest }))
    expect(await submit({ token: m.token, check: "4021", name: "Wong Seng", licence: "SG-12345", signature, sign })).toEqual({ state: "changed" })
    expect(stored("1").signature ?? null).toBeNull()
    expect(await signAll(m)).toMatchObject({ state: "done", signed: 1 })
  })

  it("never reaches a flight the link was not made for, or one signed by hand meanwhile", async () => {
    const m = await make(["1"])
    const o = await opened(m)
    const body = { token: m.token, check: "4021", name: "Wong Seng", licence: "SG-12345", signature }
    expect(await submit({ ...body, sign: [{ id: "9", digest: o.entries[0].digest }] })).toMatchObject({ state: "invalid" })
    expect(stored("9").signature ?? null).toBeNull()
    stored("1").signature = { signerName: "By hand" }
    expect(await submit({ ...body, sign: [{ id: "1", digest: o.entries[0].digest }] })).toEqual({ state: "changed" })
    expect(stored("1").signature).toEqual({ signerName: "By hand" })
  })

  it("sent twice, after an answer that was lost, is signed once", async () => {
    const m = await make(["1"])
    const o = await opened(m)
    const body = { token: m.token, check: "4021", name: "Wong Seng", licence: "SG-12345", signature, sign: o.entries.map((e) => ({ id: e.id, digest: e.digest })) }
    await submit(body)
    const seq = stored("1").serverSeq
    expect(await submit(body)).toEqual({ state: "done", signed: 1, amended: 0, returned: 0 })
    expect(stored("1").serverSeq).toBe(seq)
  })

  it("a flight sent back is not signed, says why, and is signed on the same link once put right", async () => {
    const m = await make(["1", "2"])
    const o = await opened(m)
    const [a, b] = o.entries
    const body = { token: m.token, check: "4021", name: "Wong Seng", licence: "SG-12345", signature }
    expect(await submit({ ...body, sign: [{ id: a.id, digest: a.digest }, { id: b.id, digest: b.digest }], notes: [{ id: b.id, text: "OUT was\u202e 0755\n" }] })).toEqual({ state: "done", signed: 1, amended: 0, returned: 1 })
    expect(stored("2").signature ?? null).toBeNull()
    expect((await listSignRequests(db, USER))[0]).toMatchObject({ state: "opened", signedIds: ["1"], notes: [{ flightId: "2", text: "OUT was 0755" }] })
    stored("2").outTime = "07:55"
    expect(await signAll(m)).toMatchObject({ signed: 1 })
    expect((await listSignRequests(db, USER))[0]).toMatchObject({ state: "signed", notes: [] })
  })

  it("sends flights back with no licence and no signature", async () => {
    const m = await make(["1"])
    expect(await submit({ token: m.token, check: "4021", sign: [], notes: [{ id: "1", text: "Not my flight" }] })).toEqual({ state: "done", signed: 0, amended: 0, returned: 1 })
  })
})

describe("signed with changes", () => {
  const amend = async (m: NewSignRequest, changes: Record<string, Record<string, unknown>>, over: Record<string, unknown> = {}) => {
    const o = await opened(m)
    return submit({ token: m.token, check: m.check.value, name: "Wong Seng", licence: "SG-12345", signature, sign: o.entries.map((e) => ({ id: e.id, digest: e.digest, changes: changes[e.id] })), ...over })
  }

  it("goes to the pilot, not onto the flight; the others are signed", async () => {
    const m = await make(["1", "2"])
    expect(await amend(m, { "2": { in: "10:12", landing: "night", out: "07:53" } })).toEqual({ state: "done", signed: 1, amended: 1, returned: 0 })
    expect(stored("1").signature).toBeTruthy()
    expect(stored("2")).toMatchObject({ inTime: "10:07", dayLandings: 1, serverSeq: 5 })
    expect(stored("2").signature ?? null).toBeNull()
    const r = (await listSignRequests(db, USER))[0]
    // Nothing more to come on the link, and what it brought still listed.
    expect(r.state).toBe("signed")
    expect(r.amended[0].signature.signerLicenseNumber).toBe("SG-12345")
    // OUT sent as it was is no change.
    expect(r.amended[0].flights).toEqual([expect.objectContaining({ flightId: "2", changes: { in: "10:12", landing: "night" } })])
    expect(JSON.stringify(r)).not.toContain("PRIVATE")
    // Not offered to them again while it waits, and sent twice it is there once.
    expect(await opened(m)).toMatchObject({ entries: [], signed: 1, amended: 1 })
  })

  it("declined, it is theirs to sign again; another pilot declines nothing", async () => {
    const m = await make(["1"])
    await amend(m, { "1": { flying: false } })
    await settleFlight(db, "pilot-2", m.request.id, "1")
    expect((await opened(m)).entries).toEqual([])
    await settleFlight(db, USER, m.request.id, "1")
    expect((await opened(m)).entries).toHaveLength(1)
    expect((await listSignRequests(db, USER))[0].amended).toEqual([])
  })

  it("takes figures of their kind and nothing else", async () => {
    const m = await make(["1"])
    for (const bad of [{ out: "25:00" }, { out: "" }, { flying: "yes" }, { role: "PIC" }, { landing: 3 }, { reg: "<b>" }, { flightNumber: { $gt: "" } }, { night: "9:99" }])
      expect(await amend(m, { "1": bad })).toMatchObject({ state: "invalid" })
    expect((await listSignRequests(db, USER))[0].amended).toEqual([])
    // A key that is no figure of the flight's is not kept, and by itself is no change.
    expect(await amend(m, { "1": { remarks: "x", isLocked: true } })).toMatchObject({ signed: 1, amended: 0 })
  })
})

describe("the changes themselves", () => {
  const names = { SIC: "P2", PICUS: "PIC U/S" }
  const f = { ...flight("1"), manualOverrides: { picusTime: true, nightTime: true } } as never
  const shown = { ...entryOf(f, "Ann Pilot", "CAAS"), digest: "d" }

  it("the hours follow the times, and who flew takes the landing and the role with it", () => {
    expect(amendedEntry(shown, { in: "10:17" }, names).entry).toMatchObject({ block: "2:24", capacityTime: "2:24" })
    expect(amendedEntry(shown, { out: "23:50" }, names).entry.block).toBe("10:17")
    expect(amendedEntry(shown, { flying: false }, names).entry).toMatchObject({ dayTakeoffs: 0, dayLandings: 0, capacity: "P2", role: "SIC" })
    expect(readChanges({ flying: false, landing: "night", role: "PICUS" }, shown)).toEqual({ flying: false })
  })

  it("are said was and now, with what goes with them", () => {
    expect(changeLines(shown, { in: "10:17", flying: false }, names).map((l) => `${l.label} ${l.was} ${l.now}`)).toEqual([
      "In 10:07 10:17", "Block 2:14 2:24", "You Flew As PF PM", "Logged As PIC U/S P2", "Takeoff Day None", "Landing Day None",
    ])
    expect(changeLines({ ...shown, night: "0:30" }, { out: "07:33" }, names).at(-1)).toEqual({ label: "Night", was: "0:30", now: FOLLOWS })
  })

  it("go onto the flight as the pilot's own figures would", () => {
    expect(amendmentPatch(f, { landing: "night", in: "10:17" })).toEqual({ inTime: "10:17", dayLandings: 0, nightLandings: 1, manualOverrides: { picusTime: true, nightTime: true, dayLandings: true, nightLandings: true } })
    expect(amendmentPatch(f, { flying: false })).toMatchObject({ pilotFlying: false, pilotRole: "SIC", dayLandings: 0, manualOverrides: { picusTime: false, dayLandings: false } })
  })

  it("cannot be taken once the pilot has changed something else under them", () => {
    const base = figuresToSign(f)
    expect(movedSince(f, base, { in: "10:17" })).toEqual([])
    expect(movedSince({ ...(f as object), outTime: "06:10" }, base, { in: "10:17" }).map((m) => m.field)).toEqual(["outTime"])
    // Put right by hand to what they asked for, it is what they signed.
    expect(movedSince({ ...(f as object), inTime: "10:17", picusTime: "02:24" }, base, { in: "10:17" })).toEqual([])
  })
})

describe("the link", () => {
  it("carries its secret where a message app's preview keeps it; one sent with a # still opens", () => {
    expect(signPath("abc")).toBe("/sign/abc")
    expect(tokenOf({ pathname: "/sign/abc", hash: "" })).toBe("abc")
    expect(tokenOf({ pathname: "/sign", hash: "#abc" })).toBe("abc")
    expect(tokenOf({ pathname: "/sign", hash: "" })).toBe("")
    expect(isSignPath("/sign/abc")).toBe(true)
  })
})

describe("what comes from the page", () => {
  it("a drawing is numbers, bounded, and more than a dot; nothing else of it is kept", () => {
    expect(readSignature(signature)?.strokes[0].points).toHaveLength(30)
    expect(readSignature({ ...signature, onload: "x", strokes: [{ points: line, startTime: 0, evil: "<svg>" }] })).toEqual(readSignature(signature))
    const bad = [null, "x", {}, { strokes: [] }, { strokes: [{ points: [{ x: 0.1, y: 0.1 }] }] }, { strokes: [{ points: [...line, { x: "1", y: 0 }] }] }, { strokes: [{ points: [...line, { x: 9, y: 0 }] }] }, { strokes: [{ points: [...line, { x: NaN, y: 0 }] }] }, { strokes: [{ points: Array(7000).fill({ x: 0, y: 0 }) }] }]
    for (const b of bad) expect(readSignature(b)).toBeNull()
  })

  it("a long drawing is thinned, its ends kept", () => {
    const long = Array.from({ length: 5000 }, (_, i) => ({ x: i / 4999, y: 0.5, timestamp: i }))
    const kept = readSignature({ strokes: [{ points: long, startTime: 0 }] })!.strokes[0].points
    expect(kept.length).toBeLessThanOrEqual(1201)
    expect(kept[kept.length - 1].x).toBe(1)
  })

  it("reads a licence number and a staff number as they are typed", () => {
    for (const ok of ["12345", "SG-ATPL-1234", "S1234567D", "A/1234"]) expect(licenceProblem(ok)).toBeNull()
    for (const no of ["", "ATPL", "12", "yes"]) expect(licenceProblem(no)).not.toBeNull()
    expect(normalizeCheck("004021 ")).toBe("4021")
    expect(normalizeCheck("0")).toBe("0")
    expect(cleanLine("  a\u0000\n b\u200b ", 10)).toBe("a b")
  })

  it("the message says what to have ready, and never the staff number", () => {
    const text = signingMessage({ url: "https://x/sign/t", dates: ["2026-12-21", "2026-03-12"], pilot: "Ann Pilot", check: "staff", expiresAt: Date.UTC(2027, 0, 13) })
    expect(text).toContain("sign 2 flights in my pilot logbook (12 Mar – 21 Dec 26)")
    expect(text).toContain("your staff number")
    expect(text).toContain("licence number")
    expect(text).toContain("13 Jan 27")
  })
})

describe("what the pilot is told", () => {
  const link = (over: Partial<SignRequest>): SignRequest => ({ id: "r", signer: { personId: "cap", name: "WONG", role: "pic" }, flightIds: ["1", "2", "3"], signedIds: [], notes: [], amended: [], roles: { SIC: "P2", PICUS: "PIC U/S" }, createdAt: 0, expiresAt: 0, openedAt: null, signedAt: null, state: "waiting", ...over })
  const note = { flightId: "3", text: "", at: 0 }

  it("what came back since the last look, once, and nothing of a link just heard of", () => {
    const back = link({ signedIds: ["1", "2"], notes: [note], state: "opened" })
    const first = newsOf([back], { r: [0, 0] })
    expect(first.news).toEqual(["2 signed, 1 not signed by WONG"])
    expect(newsOf([back], first.seen).news).toEqual([])
    expect(newsOf([back], {}).news).toEqual([])
  })

  it("asks for nothing where all are signed, and leads to what was amended", () => {
    expect(newsOf([link({ signedIds: ["1", "2", "3"], state: "signed" })], { r: [0, 0, 0, 1] })).toMatchObject({ news: ["3 signed by WONG"], act: false })
    const amended = [{ at: 0, signature: {}, flights: [{ flightId: "3" }] }] as unknown as SignRequest["amended"]
    const r = newsOf([link({ signedIds: ["1", "2"], amended, state: "signed" })], { r: [0, 0] })
    expect(r).toMatchObject({ news: ["1 amended, 2 signed by WONG"], act: true })
    // Kept in mind until it is decided, without asking after the link any more.
    expect(isWatching(r.seen)).toBe(false)
    expect(Object.keys(r.seen)).toEqual(["r"])
  })

  it("a finished link is asked after no more", () => {
    const r = newsOf([link({ signedIds: ["1", "2", "3"], state: "signed" })], { r: [2, 1] })
    expect(r).toEqual({ news: ["1 signed by WONG"], act: false, seen: {} })
  })
})
