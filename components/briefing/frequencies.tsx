"use client"

/**
 * A route's frequency changes as the pilot's own rows, in the order they come
 * — where there is no plan to lay them along (a flight with no brief, the
 * Notes page). Along a plan's waypoints they are `route-page.tsx`. Kept for the
 * ROUTE.
 */

import * as React from "react"
import { GripVertical, Plus, X } from "lucide-react"
import { Reorder, useDragControls } from "framer-motion"
import { SPRING } from "@/lib/motion"
import { FormSection } from "@/components/ui/form-section"
import { saveBriefingNote } from "@/lib/db"
import { refreshBriefingCaches } from "@/hooks/data/use-briefings"
import { cn } from "@/lib/utils"
import { showUndoToast } from "@/lib/utils/undo-toast"
import type { BriefingNoteRecord, FrequencyNote } from "@/types/entities/briefing.types"
import { NoteField } from "./note-text"

const NO_ROWS: FrequencyNote[] = []

/** A frequency row with a key of its own, so a row and what is typed in it move together. */
interface KeyedFrequency {
  k: number
  r: FrequencyNote
}

/**
 * The route's FIR · WP · Freq rows with NO plan to lay them along (a flight
 * with no brief to start from; with one, `route-page.tsx`), in the order they come — and in the order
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
    <FormSection title="Frequencies">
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
      className="relative grid grid-cols-[2.25rem_minmax(0,1fr)_2.75rem] items-center border-b border-border/70 bg-card"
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
      <div className="flex gap-1.5 py-1.5">
        {(
          [
            ["fir", "FIR", "FIR"],
            ["wp", "Waypoint", "WP"],
            ["freq", "Frequency", "Freq"],
          ] as const
        ).map(([field, label, placeholder]) => (
          <label key={field} className="note-well flex min-h-11 min-w-0 flex-1 cursor-text items-center rounded-[10px] px-2.5">
            <NoteField label={label} value={r[field]} placeholder={placeholder} inputMode={field === "freq" ? "decimal" : undefined} onCommit={(t) => onEdit(k, field, t)} className={field === "freq" ? cn("min-w-0 flex-1 font-semibold tabular-nums", r.freq.length > 8 ? "text-[15px]" : "text-[17px]") : "min-w-0 flex-1 text-base"} />
          </label>
        ))}
      </div>
      <button type="button" aria-label={`Remove ${name}`} onClick={() => onRemove(k)} className="flex h-11 w-11 items-center justify-center text-muted-foreground press-fade">
        <X className="h-4 w-4" />
      </button>
    </Reorder.Item>
  )
}
