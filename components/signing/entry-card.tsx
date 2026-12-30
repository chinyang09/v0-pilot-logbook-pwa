"use client"

/**
 * One flight as the signer checks it, in pairs that belong together: out and
 * in, the two pilots, takeoff and landing, the role and the night (the owner,
 * 31 Dec 2026: "synergy of information displayed"). What is wrong is put right
 * in its place; it is signed with that, and the pilot accepts it.
 */

import { useState } from "react"
import { Pencil, Undo2 } from "lucide-react"
import { SegmentedTabs } from "@/components/ui/segmented-tabs"
import { FOLLOWS, type RoleNames, type SignChanges, amendedEntry, countOf, countWords, isAmended, readChanges } from "@/lib/signing/amend"
import type { SignEntry } from "@/lib/signing/types"
import { cn } from "@/lib/utils"
import { formatDay } from "@/lib/utils/date"

export interface Mark {
  changes?: SignChanges
  /** Not to be signed, and why. */
  note?: string
}

export function EntryCard({ e, mark, onMark, moved, pilot, roles }: { e: SignEntry; mark: Mark | undefined; onMark: (m: Mark | undefined) => void; moved: boolean; pilot: string; roles: RoleNames }) {
  const [editing, setEditing] = useState(false)
  const changes = mark?.changes ?? {}
  const unsigned = mark?.note !== undefined
  const amended = isAmended(changes)
  const { entry: n, follows } = amendedEntry(e, changes, roles)
  /** One figure changed, whatever follows from it; back to what it was is no change. */
  const set = (c: Partial<SignChanges>) => {
    const next = readChanges({ ...changes, ...c }, e)
    if (next) onMark(isAmended(next) ? { changes: next } : undefined)
  }
  const drop = (k: keyof SignChanges) => {
    const { [k]: _, ...rest } = changes
    onMark(isAmended(rest) ? { changes: rest } : undefined)
  }
  const time = (k: "out" | "off" | "on" | "in" | "night", label: string, right?: boolean) => (
    <TimeField key={k} label={label} value={k === "night" ? pad(n.night) : n[k]} was={k === "night" ? pad(e.night) : e[k]} right={right} onSet={(v) => set({ [k]: v })} onDrop={() => drop(k)} />
  )
  const edit = editing && !unsigned
  // The two pilots in their seats' order; with a third aboard, all that is known is whether it was this one.
  const other: ["no", string] = ["no", e.seat && !e.others.length ? (e.seat === "sic" ? e.pic : e.sic) || "The other pilot" : "Another pilot"]
  const flyers: ["yes" | "no", string][] = e.seat === "pic" ? [["yes", pilot], other] : [other, ["yes", pilot]]

  return (
    <article id={`flight-${e.id}`} aria-label={`${e.flightNumber} ${formatDay(e.date)}`} className="tile-group">
      <div className={cn("px-4 pb-1 pt-3.5", unsigned && "opacity-55")}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[17px] font-semibold">{formatDay(e.date)}</h2>
          {!edit && <span className="shrink-0 text-[15px] font-medium tabular-nums"><Was v={e.flightNumber} now={n.flightNumber} /></span>}
        </div>
        {!edit && (n.reg || n.type) && (
          <p className="mt-0.5 text-right text-[13px] tabular-nums text-muted-foreground"><Was v={e.reg} now={n.reg} />{n.type && ` · ${n.type}`}</p>
        )}
        {moved && <p className="text-[13px] text-status-warning">Changed since you read it</p>}
        {!e.simulator && (
          <div className={cn("mt-1.5 grid grid-cols-[1fr_auto_1fr] items-end gap-2", edit && "items-start")}>
            <End code={e.from} label="Out" was={e.out} now={n.out} field={edit && time("out", "Out")} />
            <span className="pb-1.5 text-center text-[13px] tabular-nums text-muted-foreground">
              {n.block && <><span className="block text-[15px] font-medium text-foreground">{n.block}</span>block</>}
            </span>
            <End code={e.to} label="In" was={e.in} now={n.in} right field={edit && time("in", "In", true)} />
          </div>
        )}
        {edit ? (
          <div className="mt-4 space-y-4 pb-2 text-[15px]">
            <Pair>
              <Cell label="Off">{time("off", "Off")}</Cell>
              <Cell label="On" right>{time("on", "On", true)}</Cell>
            </Pair>
            <Choice
              label="Pilot Flying"
              value={n.flying ? "yes" : "no"}
              options={flyers}
              onSet={(v) => {
                const { flying: _f, role: _r, takeoff: _t, landing: _l, ...rest } = changes
                const next = readChanges({ ...rest, flying: v === "yes" }, e) ?? rest
                onMark(isAmended(next) ? { changes: next } : undefined)
              }}
            />
            {n.flying && (
              <Pair>
                {countOf(e.dayTakeoffs, e.nightTakeoffs) !== null && <Choice label="Takeoff" value={countOf(n.dayTakeoffs, n.nightTakeoffs) ?? "none"} options={COUNT} onSet={(takeoff) => set({ takeoff })} />}
                {countOf(e.dayLandings, e.nightLandings) !== null && <Choice label="Landing" value={countOf(n.dayLandings, n.nightLandings) ?? "none"} options={COUNT} onSet={(landing) => set({ landing })} />}
              </Pair>
            )}
            <Pair>
              {(e.role === "SIC" || e.role === "PICUS") && n.flying ? (
                <Choice label="Logged As" value={n.role as "SIC" | "PICUS"} options={[["SIC", roles.SIC], ["PICUS", roles.PICUS]]} onSet={(role) => set({ role })} />
              ) : (
                <Cell label="Logged As">{n.capacity || "—"}</Cell>
              )}
              <Cell label="Night" right>{time("night", "Night", true)}</Cell>
            </Pair>
            <Pair>
              <Cell label="Flight"><TextField label="Flight number" value={n.flightNumber} onSet={(flightNumber) => set({ flightNumber })} /></Cell>
              <Cell label="Aircraft" right><TextField label="Registration" right value={n.reg} onSet={(reg) => set({ reg })} /></Cell>
            </Pair>
          </div>
        ) : (
          <div className="mt-3.5 space-y-2.5 pb-2 text-[15px] leading-snug">
            {(e.off || e.on || n.off || n.on) && (
              <Pair>
                <Cell label="Off"><Was v={e.off} now={n.off} /></Cell>
                <Cell label="On" right><Was v={e.on} now={n.on} /></Cell>
              </Pair>
            )}
            <Pair>
              <Cell label="PIC" tag={e.simulator ? null : tagOf("pic", e, n)}>{e.pic || "—"}</Cell>
              <Cell label={e.simulator ? "Pilot" : "Co-pilot"} right tag={e.simulator ? null : tagOf("sic", e, n)}>{e.sic || "—"}</Cell>
            </Pair>
            {e.others.length > 0 && <Cell label="Also Aboard">{e.others.join(", ")}</Cell>}
            {(n.flying || e.flying) && !e.simulator && (
              <Pair>
                <Cell label="Takeoff"><Was v={countWords(e.dayTakeoffs, e.nightTakeoffs)} now={follows.has("takeoff") ? FOLLOWS : countWords(n.dayTakeoffs, n.nightTakeoffs)} /></Cell>
                <Cell label="Landing" right><Was v={countWords(e.dayLandings, e.nightLandings)} now={follows.has("landing") ? FOLLOWS : countWords(n.dayLandings, n.nightLandings)} /></Cell>
              </Pair>
            )}
            <Pair>
              <Cell label={e.simulator ? "Session" : "Logged As"}>{e.simulator ? e.block : <><Was v={e.capacity} now={n.capacity} /> <Was v={e.capacityTime} now={n.capacityTime} /></>}</Cell>
              {!e.simulator && <Cell label="Night" right><Was v={e.night || "0:00"} now={follows.has("night") ? FOLLOWS : n.night || "0:00"} /></Cell>}
            </Pair>
            {e.approaches.length > 0 && <Cell label={e.approaches.length > 1 ? "Approaches" : "Approach"}>{e.approaches.join(", ")}</Cell>}
          </div>
        )}
      </div>
      {unsigned && (
        <div className="px-4 pb-1">
          <label className="block text-[13px] text-status-warning" htmlFor={`note-${e.id}`}>Not signed. Why?</label>
          <textarea
            id={`note-${e.id}`}
            value={mark?.note}
            onChange={(ev) => onMark({ note: ev.target.value })}
            maxLength={300}
            rows={2}
            autoFocus
            placeholder="Not my flight"
            className="mt-1.5 block w-full resize-none rounded-lg bg-[var(--control)] px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-2 px-2 pb-2">
        {unsigned ? (
          <CardButton onClick={() => onMark(undefined)}><Undo2 aria-hidden className="h-4 w-4" />Sign It After All</CardButton>
        ) : edit ? (
          <>
            <CardButton onClick={() => { setEditing(false); onMark({ note: "" }) }}>Don&rsquo;t Sign This</CardButton>
            <span className="flex">
              {amended && <CardButton onClick={() => onMark(undefined)}>Undo</CardButton>}
              <CardButton strong onClick={() => setEditing(false)}>Done</CardButton>
            </span>
          </>
        ) : e.simulator ? (
          <CardButton onClick={() => onMark({ note: "" })}>Don&rsquo;t Sign This</CardButton>
        ) : (
          <>
            <CardButton onClick={() => setEditing(true)}><Pencil aria-hidden className="h-4 w-4" />Amend</CardButton>
            {amended && <span className="pr-2 text-[13px] text-status-warning">Amended by you</span>}
          </>
        )}
      </div>
    </article>
  )
}

const COUNT: ["none" | "day" | "night", string][] = [["none", "None"], ["day", "Day"], ["night", "Night"]]
const pad = (t: string) => (t ? t.padStart(5, "0") : "00:00")

/** Who flew it, beside the name instead of the name again. */
function tagOf(seat: "pic" | "sic", e: SignEntry, n: SignEntry): { text: string; changed: boolean } | null {
  if (!e.seat) return null
  const own = seat === e.seat
  if (!own && e.others.length > 0) return null
  return { text: own === n.flying ? "PF" : "PM", changed: e.flying !== n.flying }
}

function CardButton({ onClick, strong, children }: { onClick: () => void; strong?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex min-h-11 items-center gap-1.5 rounded-full px-2 text-[15px] text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring", strong && "px-3 font-semibold")}>
      {children}
    </button>
  )
}

const Pair = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 items-start gap-x-4 gap-y-3">{children}</div>

function Cell({ label, tag, right, children }: { label: string; tag?: { text: string; changed: boolean } | null; right?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("min-w-0", right && "text-right")}>
      <span className="block text-[13px] text-muted-foreground">
        {label}
        {tag && <span className={cn("ml-1.5 font-semibold", tag.changed ? "text-status-warning" : "text-foreground")}>{tag.text}</span>}
      </span>
      <div className="tabular-nums [overflow-wrap:anywhere]">{children}</div>
    </div>
  )
}

/** A figure, and what it was where the signer has changed it. */
function Was({ v, now }: { v: string; now: string }) {
  if (v === now) return <>{v || "—"}</>
  return (
    <>
      {v && <s className="mr-1.5 text-muted-foreground"><span className="sr-only">was </span>{v}</s>}
      <span className="font-semibold text-status-warning">{now || "None"}</span>
    </>
  )
}

function End({ code, label, was, now, right, field }: { code: string; label: string; was: string; now: string; right?: boolean; field: React.ReactNode | false }) {
  const changed = was !== now
  return (
    <div className={cn("min-w-0", right && "text-right")}>
      <span className="block text-[13px] tabular-nums text-muted-foreground">
        {label}
        {changed && !field && <s className="ml-1.5"><span className="sr-only">was </span>{was}</s>}
      </span>
      {field || <span className={cn("block text-[1.65rem] font-semibold leading-[1.15] tracking-tight tabular-nums", changed && "text-status-warning")}>{now || "—"}</span>}
      <span className={cn("block text-[17px] font-medium leading-tight", field && "mt-1.5")}>{code || "—"}</span>
    </div>
  )
}

function Choice<T extends string>({ label, value, options, onSet }: { label: string; value: T; options: [T, string][]; onSet: (v: T) => void }) {
  return (
    <div className="min-w-0" role="group" aria-label={label}>
      <span className="mb-1 block text-[13px] text-muted-foreground">{label}</span>
      <SegmentedTabs dense tabs={options.map(([value, label]) => ({ value, label }))} value={value} onChange={onSet} />
    </div>
  )
}

const BOX = "block h-11 w-full min-w-0 rounded-lg bg-[var(--control)] px-3 text-[17px] font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"

/** Four figures, the colon put in for them; anything short of a time goes back to what it was as the field is left. */
function TimeField({ label, value, was, right, onSet, onDrop }: { label: string; value: string; was: string; right?: boolean; onSet: (v: string) => void; onDrop: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? value
  return (
    <input
      aria-label={`${label}, UTC`}
      inputMode="numeric"
      autoComplete="off"
      placeholder="–– : ––"
      value={shown}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(ev) => {
        const d = ev.target.value.replace(/\D/g, "").slice(0, 4)
        const text = d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d
        setDraft(text)
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) onSet(text)
        else if (value !== was) onDrop()
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      enterKeyHint="done"
      className={cn(BOX, right && "text-right", value !== was && "text-status-warning")}
    />
  )
}

function TextField({ label, value, right, onSet }: { label: string; value: string; right?: boolean; onSet: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      autoComplete="off"
      autoCapitalize="characters"
      autoCorrect="off"
      spellCheck={false}
      maxLength={10}
      value={draft ?? value}
      onChange={(ev) => setDraft(ev.target.value.toUpperCase())}
      onBlur={() => {
        if (draft?.trim()) onSet(draft)
        setDraft(null)
      }}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      enterKeyHint="done"
      className={cn(BOX, "text-base", right && "text-right")}
    />
  )
}
