"use client"

/**
 * A route's frequency changes: along the plan's waypoints where there is one
 * (`PlanFrequencies`), else the pilot's own rows in the order they come
 * (`Frequencies`). Kept for the ROUTE.
 */

import * as React from "react"
import { GripVertical, Plus, X } from "lucide-react"
import { Reorder, useDragControls } from "framer-motion"
import { SPRING } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { FormSection } from "@/components/ui/form-section"
import { frequencyElsewhere, frequencyPlan, type FrequencyPoint } from "@/lib/briefing/frequencies"
import type { Briefing } from "@/lib/briefing/types"
import { saveBriefingNote, saveFrequencyNote } from "@/lib/db"
import { refreshBriefingCaches, useRouteNotes } from "@/hooks/data/use-briefings"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { BriefingNoteRecord, FrequencyNote } from "@/types/entities/briefing.types"
import { FoldButton } from "./parts"
import { NoteText } from "./note-text"
import { useAirportCode } from "@/hooks/use-airport-code"

const NO_ROWS: FrequencyNote[] = []

/** A frequency row with a key of its own, so a row and what is typed in it move together. */
interface KeyedFrequency {
  k: number
  r: FrequencyNote
}

/**
 * The route's FIR · WP · Freq rows with NO plan to lay them along (a flight
 * with no brief to start from; with one, `PlanFrequencies`), in the order they come — and in the order
 * the PILOT puts them (the owner, Dec 2026: "there is no way I can reorder …
 * missed out a freq in between and had to delete those below in order to add
 * the missing one"). Each row has a GRIP: dragged, the row moves (the Reorder
 * of the Settings › Navigation editor, `sortable-nav-list.tsx`), and with the
 * keyboard ↑ / ↓ on the grip moves it a place. A missed row is added at the
 * foot and carried up to where it goes; the order is saved when it is let go.
 */
export function Frequencies({ note, route }: { note: BriefingNoteRecord | null | undefined; route: string }) {
  const rows: FrequencyNote[] = note?.frequencies ?? NO_ROWS
  const nextKey = React.useRef(0)
  const keyed = (list: FrequencyNote[], keep: KeyedFrequency[] = []): KeyedFrequency[] =>
    list.map((r, i) => ({ k: keep[i]?.k ?? nextKey.current++, r }))
  const [items, setItems] = React.useState<KeyedFrequency[]>(() => keyed(rows))
  const itemsRef = React.useRef(items)
  React.useLayoutEffect(() => {
    itemsRef.current = items
  }, [items])
  const [dragging, setDragging] = React.useState(false)
  // The stored rows moved (a save coming back, another device): follow them,
  // keeping each place's key — never in the middle of a drag.
  const [seen, setSeen] = React.useState(rows)
  if (seen !== rows && !dragging) {
    setSeen(rows)
    setItems(keyed(rows, items))
  }
  const save = (next: KeyedFrequency[]) => {
    itemsRef.current = next
    setItems(next)
    void saveBriefingNote("route", route, { frequencies: next.map((x) => x.r) }).then(refreshBriefingCaches)
  }
  const edit = (k: number, field: keyof FrequencyNote, text: string) =>
    save(itemsRef.current.map((x) => (x.k === k ? { k, r: { ...x.r, [field]: text.trim().toUpperCase() } } : x)))
  const remove = (k: number) => {
    const was = itemsRef.current
    const gone = was.find((x) => x.k === k)?.r
    save(was.filter((x) => x.k !== k))
    if (gone && (gone.freq || gone.wp || gone.fir)) showUndoToast(`${gone.freq || gone.wp || gone.fir} removed`, () => save(was))
  }
  const move = (k: number, by: -1 | 1) => {
    const list = [...itemsRef.current]
    const i = list.findIndex((x) => x.k === k)
    const j = i + by
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    save(list)
  }
  return (
    <FormSection title="FIR · WP · Freq">
      <Reorder.Group as="div" axis="y" values={items} onReorder={setItems}>
        {items.map((x, i) => (
          <FrequencyRow
            key={x.k}
            item={x}
            first={i === 0}
            last={i === items.length - 1}
            onEdit={edit}
            onMove={move}
            onRemove={remove}
            onDragStart={() => setDragging(true)}
            onDragEnd={() => {
              setDragging(false)
              save(itemsRef.current)
            }}
          />
        ))}
      </Reorder.Group>
      <button type="button" onClick={() => save([...itemsRef.current, { k: nextKey.current++, r: { fir: "", wp: "", freq: "" } }])} className="flex min-h-11 w-full items-center gap-2 px-4 text-[14px] text-primary">
        <Plus className="h-4 w-4" /> Add Row
      </button>
    </FormSection>
  )
}

function FrequencyRow({
  item,
  first,
  last,
  onEdit,
  onMove,
  onRemove,
  onDragStart,
  onDragEnd,
}: {
  item: KeyedFrequency
  first: boolean
  last: boolean
  onEdit: (k: number, field: keyof FrequencyNote, text: string) => void
  onMove: (k: number, by: -1 | 1) => void
  onRemove: (k: number) => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const controls = useDragControls()
  const { k, r } = item
  const name = r.fir || r.wp || "row"
  return (
    <Reorder.Item
      as="div"
      value={item}
      // Only the grip drags: a touch on a field types, and the panel still scrolls.
      dragListener={false}
      dragControls={controls}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      whileDrag={{ scale: 1.02, zIndex: 3 }}
      transition={SPRING}
      className="relative grid grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_2.75rem] items-center border-b border-border/70 bg-card"
    >
      <button
        type="button"
        aria-label={`Move ${name} — drag, or the arrow keys`}
        onPointerDown={(e) => controls.start(e)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" && !first) {
            e.preventDefault()
            onMove(k, -1)
          } else if (e.key === "ArrowDown" && !last) {
            e.preventDefault()
            onMove(k, 1)
          }
        }}
        style={{ touchAction: "none" }}
        className="flex h-11 w-9 cursor-grab items-center justify-center text-muted-foreground/60 active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <div className="py-2 pr-3">
        <NoteText single label="FIR" value={r.fir} placeholder="FIR" onCommit={(t) => onEdit(k, "fir", t)} />
      </div>
      <div className="border-l border-border/70 px-3 py-2">
        <NoteText single label="Waypoint" value={r.wp} placeholder="WP" onCommit={(t) => onEdit(k, "wp", t)} />
      </div>
      <div className="border-l border-border/70 px-3 py-2">
        <NoteText single label="Frequency" value={r.freq} placeholder="Freq" onCommit={(t) => onEdit(k, "freq", t)} />
      </div>
      <button type="button" aria-label={`Remove ${name}`} onClick={() => onRemove(k)} className="flex h-11 w-11 items-center justify-center text-muted-foreground">
        <X className="h-4 w-4" />
      </button>
    </Reorder.Item>
  )
}


const elapsed = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`

/**
 * The frequency changes AT THE PLAN'S WAYPOINTS (the owner, Dec 2026: "we
 * already have the waypoint from flight plan … record at which waypoints do we
 * expect freq change and what freq. That can be used for future same
 * flights"): the first waypoint past each FIR boundary, where a change is
 * expected, and every one that has a frequency — in the order flown, with its
 * time from take-off. "All Waypoints" opens the rest, so a change anywhere is
 * written where it happens. Kept for the ROUTE (`frequencyPlan`).
 */
export function PlanFrequencies({ b, note, route }: { b: Briefing; note: BriefingNoteRecord | null | undefined; route: string }) {
  const codes = useAirportCode()
  const [all, setAll] = React.useState(false)
  const { points, others } = React.useMemo(() => frequencyPlan(b, note?.frequencies ?? []), [b, note?.frequencies])
  const order = React.useMemo(() => points.filter((p) => !p.note).map((p) => p.wp), [points])
  const save = (point: FrequencyPoint, freq: string) => {
    // A row that is no waypoint of the plan is the note itself, edited where it stands.
    const own = point.note
    const kept = note?.frequencies ?? NO_ROWS
    const saved = own
      ? saveBriefingNote("route", route, { frequencies: kept.flatMap((n) => (n !== own ? [n] : freq.trim() ? [{ ...n, freq: freq.trim().toUpperCase() }] : [])) })
      : saveFrequencyNote(route, point, freq, order)
    void saved.then(refreshBriefingCaches)
  }
  const elsewhere = useRouteNotes(note !== undefined)
  const shown = all ? points : points.filter((p) => p.boundary || p.freq)
  const hidden = points.length - points.filter((p) => p.boundary || p.freq).length
  return (
    <FormSection title={`Frequencies · ${codes.route(route)}`}>
      {shown.map((p, i) => {
        const found = p.freq || p.note ? null : frequencyElsewhere(elsewhere, route, p)
        return (
        <React.Fragment key={p.note ? `note-${i}` : p.wp}>
          {p.fir && p.fir !== shown[i - 1]?.fir && (
            <p className="border-b border-border/70 bg-secondary/40 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{p.fir}</p>
          )}
          <label className={cn("grid min-h-11 grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1.1fr)] items-center gap-x-3 px-4", !found && "border-b border-border/70 last:border-b-0")}>
            <span className="truncate text-[14px] font-semibold text-foreground">{p.wp || <span className="font-normal text-muted-foreground">—</span>}</span>
            <span className="text-right text-[12px] tabular-nums text-muted-foreground">{p.elapsedMin === null ? "" : elapsed(p.elapsedMin)}</span>
            <NoteText single label={p.wp ? `Frequency at ${p.wp}` : `Frequency in ${p.fir || "this route"}, no waypoint`} value={p.freq} placeholder="Freq" onCommit={(t) => save(p, t)} className="py-2 tabular-nums" />
          </label>
          {found && <FrequencyFrom found={found} wp={p.wp} onUse={(f) => save(p, f)} />}
        </React.Fragment>
        )
      })}
      {hidden > 0 && (
        <FoldButton open={all} onClick={() => setAll((o) => !o)}>
          {all ? "Only the changes" : `All Waypoints · ${order.length}`}
        </FoldButton>
      )}
      {others.length > 0 && (
        <div className="border-t border-border/70">
          <p className="px-4 pb-0.5 pt-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Not on this plan</p>
          {others.map((n, i) => (
            <div key={`${n.fir}:${n.wp}:${i}`} className="flex min-h-11 items-center gap-3 px-4 text-[14px] tabular-nums">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{[n.fir, n.wp].filter(Boolean).join(" · ") || "No waypoint"}</span>
              <span className="text-foreground">{n.freq}</span>
              <button
                type="button"
                aria-label={`Remove ${n.wp || n.fir || n.freq}`}
                onClick={() => {
                  const was = note?.frequencies ?? []
                  const put = (frequencies: FrequencyNote[]) => saveBriefingNote("route", route, { frequencies }).then(refreshBriefingCaches)
                  void put(was.filter((x) => x !== n))
                  showUndoToast(`${n.freq} removed`, () => put(was))
                }}
                className="-mr-3 flex h-11 w-11 items-center justify-center text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </FormSection>
  )
}

/** The frequency the pilot has at this waypoint on another route, a tap away. */
function FrequencyFrom({ found, wp, onUse }: { found: { route: string; freq: string }; wp: string; onUse: (freq: string) => void }) {
  const codes = useAirportCode()
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 pb-2 last:border-b-0">
      <span className="min-w-0 truncate text-[12px] text-muted-foreground">{codes.route(found.route)}</span>
      <button type="button" aria-label={`Use ${found.freq} at ${wp}, from ${codes.route(found.route)}`} onClick={() => onUse(found.freq)} className="control-surface h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium tabular-nums text-foreground">
        Use {found.freq}
      </button>
    </div>
  )
}
