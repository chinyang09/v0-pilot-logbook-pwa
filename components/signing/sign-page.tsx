"use client"

/**
 * Where a captain with no account checks a pilot's flights and signs them
 * (`lib/signing/`). One page, in the order it is done: their staff number,
 * each flight in full, their name and licence number, their signature. What is
 * still needed stands over the button from the start, so nobody finds out
 * about the licence number at the end.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { Check, PenLine, PlaneLanding, PlaneTakeoff, Undo2 } from "lucide-react"
import { SignatureDialog } from "@/components/signature-dialog"
import { SignatureMark } from "@/components/signature-mark"
import { Button } from "@/components/ui/button"
import { FormSection } from "@/components/ui/form-section"
import { PageLoading } from "@/components/ui/page-loading"
import { cn } from "@/lib/utils"
import { askServer, NO_ANSWER } from "@/lib/utils/ask-server"
import { formatDay } from "@/lib/utils/date"
import { plural } from "@/lib/utils/string"
import { licenceProblem, nameProblem, statementOf } from "@/lib/signing/rules"
import type { OpenAnswer, SignEntry, SignSubmission, SubmitAnswer } from "@/lib/signing/types"
import type { FlightSignature } from "@/types/entities/flight.types"

type Open = Extract<OpenAnswer, { state: "open" }>
type Check = Extract<OpenAnswer, { state: "check" }>
type View =
  | { state: "loading" }
  | { state: "failed" }
  | Exclude<OpenAnswer, Open>
  | Open
  | { state: "done"; pilot: string; signed: number; returned: number; signature: FlightSignature | null }

const DRAFT_KEY = "ooo:signing"
interface Draft {
  token: string
  check: string
  name: string
  licence: string
  /** Flights marked wrong, and why. Lost with the page, one would have been signed. */
  notes: Record<string, string>
}
/** Kept for this tab alone: a phone drops the page while the signer looks their licence up. */
function readDraft(token: string): Partial<Draft> {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null
    return d?.token === token ? d : {}
  } catch {
    return {}
  }
}
function keepDraft(d: Draft | null) {
  try {
    if (d) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d))
    else sessionStorage.removeItem(DRAFT_KEY)
  } catch {}
}

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  const res = await askServer("/api/sign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" })
  const answer = await res.json().catch(() => null)
  if (!res.ok || !answer?.state) throw new Error(answer?.error ?? NO_ANSWER)
  return answer as T
}

const CLOSED: Record<Extract<OpenAnswer, { state: "closed" }>["why"], [string, string]> = {
  expired: ["This Link Has Run Out", "Ask the pilot who sent it for a new one."],
  cancelled: ["This Link Was Taken Back", "Ask the pilot who sent it for a new one."],
  replaced: ["There Is a Newer Link", "The pilot has sent you another. Open that one."],
  locked: ["This Link Is Locked", "The wrong number was entered five times. Ask the pilot who sent it for a new one."],
  unknown: ["Nothing to Open", "This page opens from the link a pilot sends you. If yours brought you here, ask for it again: part of it may be missing."],
}

function Shell({ children, foot }: { children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <main className="page-flat h-full overflow-y-auto overflow-x-hidden overscroll-contain">
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-panel pt-safe">
        <div className="flex-1 space-y-6 pb-8 pt-6">{children}</div>
        {foot}
      </div>
    </main>
  )
}

function Title({ children, text }: { children: React.ReactNode; text?: React.ReactNode }) {
  return (
    <header className="px-1">
      <h1 className="text-[1.8rem] font-bold leading-[1.2] tracking-tight">{children}</h1>
      {text && <p className="mt-2 text-[15px] leading-snug text-muted-foreground">{text}</p>}
    </header>
  )
}

export function SignPage() {
  const [view, setView] = useState<View>({ state: "loading" })
  const [token, setToken] = useState("")
  const [check, setCheck] = useState("")

  const open = useCallback(async (t: string, c: string) => {
    try {
      const answer = await ask<OpenAnswer>({ action: "open", token: t, check: c })
      if (answer.state === "open") {
        setCheck(c)
        keepDraft({ name: answer.signer.name, licence: "", notes: {}, ...readDraft(t), token: t, check: c })
      }
      setView(answer)
    } catch {
      setView({ state: "failed" })
    }
  }, [])

  const start = useCallback(() => {
    const t = window.location.hash.slice(1)
    setToken(t)
    if (t) void open(t, readDraft(t).check ?? "")
    else setView({ state: "closed", why: "unknown" })
  }, [open])

  useEffect(() => {
    const first = window.setTimeout(start, 0)
    window.addEventListener("hashchange", start)
    return () => {
      window.clearTimeout(first)
      window.removeEventListener("hashchange", start)
    }
  }, [start])

  if (view.state === "loading") return <PageLoading />
  if (view.state === "failed")
    return (
      <Shell>
        <Title text={NO_ANSWER}>No Connection</Title>
        <Button size="lg" onClick={start}>Try Again</Button>
      </Shell>
    )
  if (view.state === "closed") {
    const [title, text] = CLOSED[view.why]
    return (
      <Shell>
        <Title text={text}>{title}</Title>
      </Shell>
    )
  }
  if (view.state === "check") return <Gate key={view.left ?? "first"} ask={view} onCheck={(c) => open(token, c)} />
  if (view.state === "done") return <Done view={view} />
  return <Review key={token} open={view} token={token} check={check} onView={setView} onReopen={() => ask<OpenAnswer>({ action: "open", token, check })} />
}

function Gate({ ask: a, onCheck }: { ask: Check; onCheck: (check: string) => Promise<void> }) {
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const staff = a.kind === "staff"
  return (
    <Shell>
      <Title text={<><span className="font-medium text-foreground">{a.pilot}</span> has asked you to check and sign flights in their pilot logbook. You will need your licence number.</>}>Check & Sign</Title>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (!value.trim() || busy) return
          setBusy(true)
          void onCheck(value).finally(() => setBusy(false))
        }}
      >
        <FormSection>
          <Field label={staff ? "Your Staff Number" : "Code"} value={value} onChange={setValue} inputMode={staff ? "text" : "numeric"} autoFocus placeholder={staff ? "To open the flights" : "They sent it to you"} />
        </FormSection>
        {a.left !== undefined && (
          <p role="alert" className="px-4 text-sm text-status-warning">
            {staff ? "Not the staff number this was sent to." : "Not the code."} {plural(a.left, "try", "tries")} left.
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!value.trim() || busy}>
          {busy ? "Opening…" : "Open"}
        </Button>
      </form>
    </Shell>
  )
}

function Field({
  label,
  value,
  onChange,
  inputMode,
  autoFocus,
  caps,
  problem,
  inputRef,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  inputMode?: "text" | "numeric"
  autoFocus?: boolean
  caps?: boolean
  problem?: string | null
  inputRef?: React.Ref<HTMLInputElement>
  placeholder?: string
}) {
  return (
    <label className="row-divider flex min-h-14 cursor-text items-center gap-3 px-4 py-2">
      <span className={cn("shrink-0", problem && "text-status-warning")}>{label}</span>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode={inputMode}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize={caps ? "characters" : "words"}
        autoCorrect="off"
        spellCheck={false}
        maxLength={80}
        placeholder={placeholder}
        aria-invalid={problem ? true : undefined}
        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-right text-base text-foreground outline-none placeholder:text-muted-foreground"
      />
    </label>
  )
}

const cell = (label: string, value: React.ReactNode) =>
  value ? (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums [overflow-wrap:anywhere]">{value}</dd>
    </div>
  ) : null

const counts = (day: number, night: number) => [day && `${day} day`, night && `${night} night`].filter(Boolean).join(" · ")

function EntryCard({ e, note, onNote, changed, pilot }: { e: SignEntry; note: string | undefined; onNote: (text: string | undefined) => void; changed: boolean; pilot: string }) {
  const back = note !== undefined
  const takeoffs = counts(e.dayTakeoffs, e.nightTakeoffs)
  const landings = counts(e.dayLandings, e.nightLandings)
  return (
    <article id={`flight-${e.id}`} aria-label={`${e.flightNumber} ${formatDay(e.date)}`} className={cn("tile-group", back && "[&_[data-figures]]:opacity-55")}>
      <div data-figures className="px-4 pb-3 pt-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">{formatDay(e.date)}</h2>
          <span className="shrink-0 tabular-nums text-muted-foreground">{e.flightNumber}</span>
        </div>
        {changed && <p className="text-[13px] text-status-warning">Changed since you read it</p>}
        {!e.simulator && (
          <div className="mt-2.5 flex items-end justify-between gap-3">
            <End code={e.from} time={e.out} label="Out" />
            <div className="min-w-0 flex-1 pb-1 text-center">
              <span className="block text-[13px] tabular-nums text-muted-foreground">{e.block ? `${e.block} block` : ""}</span>
              <span aria-hidden className="mt-1 block border-t border-border" />
            </div>
            <End code={e.to} time={e.in} label="In" right />
          </div>
        )}
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[15px] leading-snug">
          {cell("Aircraft", e.aircraft)}
          {cell("Off · On", e.off || e.on ? `${e.off || "—"} · ${e.on || "—"}` : "")}
          {cell("PIC", e.pic)}
          {cell(e.simulator ? "Pilot" : "Co-pilot", e.sic)}
          {cell("Also Aboard", e.others.join(", "))}
          {!e.simulator && cell("Pilot Flying", e.flying ? pilot : "The other pilot")}
          {cell(e.simulator ? "Session" : `Logged as ${e.capacity || "—"}`, e.simulator ? e.block : e.capacityTime || "0:00")}
          {cell("Night", e.night)}
          {cell("Takeoffs", takeoffs && <><PlaneTakeoff aria-hidden className="mr-1.5 inline h-4 w-4 text-muted-foreground" />{takeoffs}</>)}
          {cell("Landings", landings && <><PlaneLanding aria-hidden className="mr-1.5 inline h-4 w-4 text-muted-foreground" />{landings}</>)}
          {cell("Approach", e.approaches.join(", "))}
        </dl>
      </div>
      {back && (
        <div className="px-4 pb-2">
          <label className="block text-[13px] text-muted-foreground" htmlFor={`note-${e.id}`}>
            What should it be? It goes back to {pilot}, not signed.
          </label>
          <textarea
            id={`note-${e.id}`}
            value={note}
            onChange={(ev) => onNote(ev.target.value)}
            maxLength={300}
            rows={2}
            autoFocus
            className="mt-1.5 block w-full resize-none rounded-lg bg-[var(--control)] px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
      <div className="px-2 pb-2">
        <button
          type="button"
          onClick={() => onNote(back ? undefined : "")}
          className="flex min-h-10 items-center gap-1.5 rounded-full px-2 text-sm text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {back ? <><Undo2 aria-hidden className="h-4 w-4" />It&rsquo;s Right</> : "Something Wrong?"}
        </button>
      </div>
    </article>
  )
}

function End({ code, time, label, right }: { code: string; time: string; label: string; right?: boolean }) {
  return (
    <div className={cn("shrink-0", right && "text-right")}>
      <span className="block text-[13px] tabular-nums text-muted-foreground">
        {label} <span className="text-foreground">{time || "—"}</span>
      </span>
      <span className="block text-xl font-semibold leading-tight tracking-tight">{code || "—"}</span>
    </div>
  )
}

function Review({ open, token, check, onView, onReopen }: { open: Open; token: string; check: string; onView: (v: View) => void; onReopen: () => Promise<OpenAnswer> }) {
  const [entries, setEntries] = useState(open.entries)
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())
  const [notes, setNotes] = useState<Record<string, string>>(() => {
    const kept = readDraft(token).notes ?? {}
    return Object.fromEntries(open.entries.flatMap((e) => (typeof kept[e.id] === "string" ? [[e.id, kept[e.id]]] : [])))
  })
  const [name, setName] = useState(() => readDraft(token).name ?? open.signer.name)
  const [licence, setLicence] = useState(() => readDraft(token).licence ?? "")
  const [asked, setAsked] = useState(false)
  const [signing, setSigning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const licenceRef = useRef<HTMLInputElement>(null)

  useEffect(() => keepDraft({ token, check, name, licence, notes }), [token, check, name, licence, notes])

  const toSign = entries.filter((e) => notes[e.id] === undefined)
  const back = entries.length - toSign.length
  const nameBad = nameProblem(name)
  const licenceBad = licenceProblem(licence.trim())
  const need = toSign.length === 0 ? null : (nameBad ?? licenceBad)

  const send = async (signature: FlightSignature | null) => {
    setBusy(true)
    setError(null)
    try {
      const body: SignSubmission & { action: "submit" } = {
        action: "submit",
        token,
        check,
        name: name.trim(),
        licence: licence.trim(),
        signature,
        sign: signature ? toSign.map((e) => ({ id: e.id, digest: e.digest })) : [],
        notes: Object.entries(notes).map(([id, text]) => ({ id, text })),
      }
      const answer = await ask<SubmitAnswer>(body as unknown as Record<string, unknown>)
      if (answer.state === "done") {
        keepDraft(null)
        onView({ state: "done", pilot: open.pilot, signed: answer.signed, returned: answer.returned, signature })
      } else if (answer.state === "changed") {
        // Corrected, or signed another way, while it was being read.
        const next = await onReopen()
        if (next.state !== "open") return onView(next)
        const was = new Map(entries.map((e) => [e.id, e.digest]))
        const moved = next.entries.filter((e) => was.get(e.id) !== e.digest).map((e) => e.id)
        setChanged(new Set(moved))
        setEntries(next.entries)
        // To the flight that changed, or the top where one has only gone.
        requestAnimationFrame(() => document.getElementById(moved[0] ? `flight-${moved[0]}` : "flights")?.scrollIntoView({ block: moved[0] ? "center" : "start" }))
        setError(`${open.pilot} changed the flights while you were reading. Check them again.`)
      } else if (answer.state === "invalid") setError(answer.reason)
      else onView(answer)
    } catch (err) {
      setError(err instanceof Error ? err.message : NO_ANSWER)
    } finally {
      setBusy(false)
    }
  }

  const act = () => {
    if (busy) return
    if (toSign.length === 0) return void send(null)
    if (!need) return setSigning(true)
    setAsked(true)
    const field = nameBad ? nameRef.current : licenceRef.current
    field?.scrollIntoView({ block: "center" })
    field?.focus({ preventScroll: true })
  }

  if (entries.length === 0)
    return (
      <Shell>
        <Title text={open.signed > 0 ? `${plural(open.signed, "flight")} on this link ${open.signed === 1 ? "is" : "are"} signed. There is nothing more to do.` : `${open.pilot} has nothing left for you to sign here.`}>
          {open.signed > 0 ? "All Signed" : "Nothing to Sign"}
        </Title>
      </Shell>
    )

  return (
    <Shell
      foot={
        <div className="sticky bottom-0 -mx-1 bg-chrome px-1 pt-3 [padding-bottom:max(1rem,env(safe-area-inset-bottom))]">
          <p role="status" className={cn("mb-2 text-center text-[13px]", error || (asked && need) ? "text-status-warning" : "text-muted-foreground")}>
            {error ?? (toSign.length === 0 ? "Nothing is signed. These go back with what you wrote." : need ? `${need}, then sign` : "Next, your signature")}
          </p>
          <Button size="lg" className="w-full text-[15px]" onClick={act} disabled={busy}>
            {toSign.length > 0 && <PenLine aria-hidden />}
            {busy ? "Sending…" : toSign.length === 0 ? `Send Back ${plural(back, "Flight")}` : `Sign ${plural(toSign.length, "Flight")}`}
          </Button>
        </div>
      }
    >
      <Title
        text={
          <>
            {plural(entries.length, "flight")} in <span className="font-medium text-foreground">{open.pilot}</span>&rsquo;s pilot logbook. Check each one, add your licence number, then sign. Times are UTC.
          </>
        }
      >
        Check & Sign
      </Title>
      <div id="flights" className="space-y-3">
        {entries.map((e) => (
          <EntryCard
            key={e.id}
            e={e}
            pilot={open.pilot}
            changed={changed.has(e.id)}
            note={notes[e.id]}
            onNote={(text) =>
              setNotes((all) => {
                const { [e.id]: _, ...rest } = all
                return text === undefined ? rest : { ...rest, [e.id]: text }
              })
            }
          />
        ))}
      </div>
      {toSign.length > 0 && (
        <div className="space-y-3">
          <FormSection title="Who Is Signing">
            <Field label="Name" value={name} onChange={setName} inputRef={nameRef} problem={asked ? nameBad : null} placeholder="As on your licence" />
            <Field label="Licence Number" value={licence} onChange={setLicence} inputRef={licenceRef} caps problem={asked ? licenceBad : null} placeholder="Needed to sign" />
          </FormSection>
          <p className="px-4 text-[15px] leading-snug">{statementOf(open.signer.role, toSign.length)}</p>
          <p className="px-4 text-[13px] leading-snug text-muted-foreground">Your name, licence number and signature are kept in {open.pilot}&rsquo;s logbook.</p>
        </div>
      )}
      <SignatureDialog
        open={signing}
        onClose={() => setSigning(false)}
        title={`Sign ${plural(toSign.length, "Flight")}`}
        covers={`${open.pilot}'s logbook`}
        saveLabel="Sign"
        alone
        flightCrew={[{ id: "signer", name: name.trim(), role: open.signer.role, licenseNumber: licence.trim() }]}
        onSave={(signature) => void send(signature)}
      />
    </Shell>
  )
}

function Done({ view }: { view: Extract<View, { state: "done" }> }) {
  return (
    <Shell>
      <Title
        text={
          <>
            {view.signed > 0 && <>{plural(view.signed, "flight")} signed in {view.pilot}&rsquo;s logbook. </>}
            {view.returned > 0 && <>{plural(view.returned, "flight")} sent back to be put right{view.signed > 0 ? "" : ", not signed"}. </>}
            You can close this page.
          </>
        }
      >
        <span className="flex items-center gap-2.5">
          <Check aria-hidden className="h-7 w-7 text-status-valid" />
          {view.signed > 0 ? "Signed" : "Sent Back"}
        </span>
      </Title>
      {view.signature && (
        <div className="tile-group px-6 py-4">
          <SignatureMark signature={view.signature} height={96} />
        </div>
      )}
    </Shell>
  )
}
