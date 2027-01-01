"use client"

/**
 * A text the pilot writes — sector info, an airport's notes, what to remember
 * of a colleague — and, on one line, a frequency (`NoteField`).
 *
 * It stands in a WELL, a tint of the accent, wherever it is: what is in one is
 * the pilot's own and a tap changes it, and everything else on the page is
 * somebody else's (the owner, 26 Dec 2026, on the brief as drawn). Until it is
 * tapped it is READ (`NoteRead`) — for one runway, that runway's lines alone.
 * Tapped, it opens as LINES (`note-lines.ts`): each runway, number and bullet
 * in the margin with its words beside it, a line added for a runway in one
 * tap, Enter for the next, × to take one off (Undo).
 *
 * It keeps its own draft while being edited, so a sync landing underneath
 * cannot overwrite a word being typed, and commits on leaving and after a
 * pause. A note emptied has an Undo, since a note is in no Bin.
 */

import * as React from "react"
import { flushSync } from "react-dom"
import { X } from "lucide-react"
import { atFrequencies, lineFor, noteLayout, type NoteLine } from "@/lib/briefing/note-layout"
import { addLine, addRunwayLine, breakLine, dropLine, joinUp, linesOf, markOf, numbered, pasteLines, runwaysLeft, settledText, textOf, type EditLine, type Edited } from "@/lib/briefing/note-lines"
import { cleanPaste, runwayLabels } from "@/lib/briefing/note-typing"
import { stepClosed, taxiSteps, type TaxiStep } from "@/lib/briefing/taxi"
import { haptic } from "@/lib/utils/haptics"
import { showUndoToast } from "@/lib/utils/undo-toast"
import { cn } from "@/lib/utils"

/** Shorter than this is typed again sooner than an Undo is reached. */
const WORTH_UNDOING = 8
/**
 * The field closes a moment after it is left: closed on the press that left
 * it, everything under it moved up before the finger lifted, and the tap on
 * the next note landed on nothing.
 */
const CLOSE_AFTER_MS = 200
const COMMIT_AFTER_MS = 900

/** The words of a field in a box that grows with them, with no measuring: an invisible copy under it. */
const GROWS = "block w-full whitespace-pre-wrap break-words leading-snug [grid-area:1/1]"

/** What was typed, committed after a pause and whenever the field goes — a system Back takes a page away with no blur. */
function useCommit(value: string, onCommit: (next: string) => void) {
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const waiting = React.useRef<string | null>(null)
  const commitRef = React.useRef(onCommit)
  const valueRef = React.useRef(value)
  React.useEffect(() => {
    commitRef.current = onCommit
    valueRef.current = value
  })
  const flush = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = waiting.current
    waiting.current = null
    if (next !== null && next !== valueRef.current) commitRef.current(next)
  }, [])
  const later = React.useCallback(
    (next: string) => {
      waiting.current = next
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(flush, COMMIT_AFTER_MS)
    },
    [flush],
  )
  React.useEffect(() => flush, [flush])
  return { later, flush, commitRef }
}

/** The line being typed in stays in sight: over the keyboard, or the bar at the foot, with the row of lines to add under it. */
function reveal(field: HTMLElement) {
  const scroller = field.closest<HTMLElement>(".overflow-y-auto")
  if (!scroller) return
  const vv = window.visualViewport
  const seen = vv ? vv.offsetTop + vv.height : window.innerHeight
  const keyboard = seen < window.innerHeight - 120
  const foot = seen - (keyboard ? 8 : 96)
  const line = field.getBoundingClientRect()
  // The whole editor where it fits, else the line with the row under it.
  const whole = field.closest("[data-note-edit]")?.getBoundingClientRect().bottom ?? line.bottom
  const over = (whole - line.top < foot - 200 ? whole : line.bottom + 56) - foot
  if (over > 0) scroller.scrollTop += over
}

/** One line, always a field: a frequency, a waypoint. */
export function NoteField({ value, onCommit, placeholder, label, className, inputMode }: { value: string; onCommit: (next: string) => void; placeholder?: string; label: string; className?: string; inputMode?: "decimal" }) {
  const [draft, setDraft] = React.useState(value)
  const [editing, setEditing] = React.useState(false)
  const entered = React.useRef(value)
  const { later, flush, commitRef } = useCommit(value, onCommit)
  const [seen, setSeen] = React.useState(value)
  if (value !== seen && !editing) {
    setSeen(value)
    setDraft(value)
  }
  return (
    // The words themselves size it: a textarea's own width is twenty letters.
    <div className={cn("relative", className)}>
      <span aria-hidden className="invisible block whitespace-pre-wrap break-words leading-snug">
        {draft || placeholder}
        {"\u200b"}
      </span>
      <textarea
        aria-label={label}
        placeholder={placeholder}
        rows={1}
        value={draft}
        inputMode={inputMode}
        onFocus={(e) => {
          setEditing(true)
          entered.current = draft
          e.currentTarget.select()
        }}
        onBlur={(e) => {
          flush()
          if (document.activeElement === e.currentTarget) return
          setEditing(false)
          const was = entered.current
          if (draft.trim() || was.trim().length < WORTH_UNDOING) return
          const restore = commitRef.current
          showUndoToast(`${label} cleared`, () => {
            setDraft(was)
            restore(was)
          })
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== "Escape") return
          e.preventDefault()
          e.currentTarget.blur()
        }}
        onChange={(e) => {
          const next = cleanPaste(e.target.value).replace(/\n/g, " ")
          setDraft(next)
          later(next)
        }}
        className="absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre-wrap break-words bg-transparent p-0 leading-snug text-inherit outline-none [text-align:inherit] placeholder:font-normal placeholder:text-muted-foreground"
      />
    </div>
  )
}

const NONE: readonly string[] = []

export function NoteText({
  value,
  onCommit,
  placeholder,
  label,
  className,
  runway,
  runways,
  taxi = false,
  closed = NONE,
}: {
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  label: string
  className?: string
  /** The runway it is read for: its lines alone, where the note speaks of it. All of them are there to edit. */
  runway?: string | null
  /** The airport's runway ends (and its other notes, to read them from): a line for one is offered while typing. */
  runways?: { ends: readonly string[]; others?: readonly (string | undefined)[] }
  /** A taxi route: its taxiways each stand apart. */
  taxi?: boolean
  /** The taxiways closed while the flight is there. */
  closed?: readonly string[]
}) {
  // The words as they stand here, ahead of the record they are on their way to.
  const [draft, setDraft] = React.useState(value)
  const [lines, setLines] = React.useState<EditLine[] | null>(null)
  const [seen, setSeen] = React.useState(value)
  if (value !== seen && !lines) {
    setSeen(value)
    setDraft(value)
  }
  const { later, flush, commitRef } = useCommit(value, onCommit)
  const entered = React.useRef(value)
  const closing = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const box = React.useRef<HTMLDivElement>(null)
  const onLine = React.useRef(0)
  /** The line and the place in it the caret goes to once the lines are drawn. */
  const caret = React.useRef<{ at: number; caret: number } | null>(null)
  React.useEffect(() => () => void (closing.current && clearTimeout(closing.current)), [])
  React.useLayoutEffect(() => {
    const to = caret.current
    if (!to || !lines) return
    caret.current = null
    const field = box.current?.querySelectorAll("textarea")[to.at]
    field?.focus({ preventScroll: true })
    field?.setSelectionRange(to.caret, to.caret)
    if (field) reveal(field)
  }, [lines])
  const editing = lines !== null
  React.useEffect(() => {
    if (!editing) return
    // The keyboard arrives after the tap that asked for it.
    const onResize = () => {
      const field = document.activeElement
      if (field instanceof HTMLElement && box.current?.contains(field)) reveal(field)
    }
    const vv = window.visualViewport
    vv?.addEventListener("resize", onResize)
    return () => vv?.removeEventListener("resize", onResize)
  }, [editing])

  const put = (next: EditLine[]) => {
    setLines(next)
    later(settledText(next))
  }
  const apply = (e: Edited | null) => {
    if (!e) return
    caret.current = { at: e.at, caret: e.caret }
    onLine.current = e.at
    put(e.lines)
  }
  /** Into the field inside the tap itself — iOS raises its keyboard only then. */
  const edit = (offset: number) => {
    const all = linesOf(draft.replace(/\s+$/, ""))
    let rest = offset
    let at = 0
    while (at < all.length - 1 && rest > textOf([all[at]]).length) rest -= textOf([all[at++]]).length + 1
    entered.current = draft
    onLine.current = at
    caret.current = { at, caret: Math.max(0, Math.min(all[at].text.length, rest - all[at].head.length)) }
    flushSync(() => setLines(all))
  }
  const close = () => {
    if (!lines) return
    const text = settledText(lines)
    // Opened and left: the note as it was, to the character.
    if (text !== entered.current.replace(/\s+$/, "")) later(text)
    flush()
    setDraft(text)
    setSeen(value)
    setLines(null)
    const was = entered.current
    if (text || was.trim().length < WORTH_UNDOING) return
    const restore = commitRef.current
    showUndoToast(`${label} cleared`, () => {
      setDraft(was)
      restore(was)
    })
  }

  if (!lines) return <NoteRead text={draft} label={label} placeholder={placeholder} runway={runway} taxi={taxi} closed={closed} className={className} onEdit={edit} />

  const offered = runways ? runwaysLeft(lines, runway && !runways.ends.includes(runway) ? [runway, ...runwayLabels(runways.ends, "", runways.others)] : runwayLabels(runways.ends, "", runways.others)) : []
  // The one it is read for is the one most likely wanted.
  const first = runway ? offered.filter((r) => r.slice(0, 2) === runway.slice(0, 2)) : []
  // Nothing in the margin, no margin.
  const marked = lines.some((l) => markOf(l).mark)
  const add = (to: (line: number) => Edited) => {
    haptic("tick")
    apply(to(Math.min(onLine.current, lines.length - 1)))
  }
  const chip = "control-surface h-9 min-w-10 shrink-0 rounded-full px-3 text-[13px] font-medium tabular-nums text-foreground"
  return (
    <div
      ref={box}
      data-note-edit
      className="note-well rounded-[12px] p-1.5 ring-2 ring-primary/70"
      onFocus={() => {
        if (closing.current) clearTimeout(closing.current)
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        flush()
        // The app went to the background, to copy something from another: the
        // field is still the pilot's when they come back.
        if (document.activeElement === e.target) return
        if (closing.current) clearTimeout(closing.current)
        closing.current = setTimeout(close, CLOSE_AFTER_MS)
      }}
      onKeyDown={(e) => {
        // Out of the note, not out of the card or panel it is in.
        if (e.key !== "Escape") return
        e.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur()
      }}
    >
      {lines.map((l, i) => {
        const { mark, runway: isRunwayLine } = markOf(l)
        return (
          <div key={i} className={cn("grid items-start border-b border-border/70", marked ? "grid-cols-[2.75rem_minmax(0,1fr)_2.25rem]" : "grid-cols-[0.375rem_minmax(0,1fr)_2.25rem]")}>
            <span className={cn("py-2.5 pl-1.5 text-[14px] leading-snug tabular-nums", isRunwayLine ? "font-semibold text-foreground" : "text-muted-foreground")}>{mark}</span>
            <div className="grid min-h-11 py-2.5 text-base text-foreground">
              <span aria-hidden className={cn(GROWS, "invisible")}>
                {l.text}{" "}
              </span>
              <textarea
                aria-label={`${label}, ${isRunwayLine ? `runway ${mark}` : `line ${i + 1}`}`}
                rows={1}
                value={l.text}
                placeholder={lines.length === 1 && !mark ? placeholder : undefined}
                onFocus={() => {
                  onLine.current = i
                }}
                onKeyDown={(e) => {
                  const f = e.currentTarget
                  const at0 = f.selectionStart === 0 && f.selectionEnd === 0
                  if (e.key === "Backspace" && at0) {
                    const joined = joinUp(lines, i)
                    if (!joined) return
                    e.preventDefault()
                    apply(joined)
                  } else if (e.key === "ArrowUp" && at0 && i > 0) {
                    e.preventDefault()
                    apply({ lines, at: i - 1, caret: lines[i - 1].text.length })
                  } else if (e.key === "ArrowDown" && f.selectionStart === l.text.length && i < lines.length - 1) {
                    e.preventDefault()
                    apply({ lines, at: i + 1, caret: 0 })
                  }
                }}
                onChange={(e) => {
                  const typed = e.target.value
                  // Enter reaches the text on every keyboard; its key does not.
                  const parts = typed.split("\n")
                  if (parts.length === 2 && parts.join("") === l.text) apply(breakLine(lines, i, parts[0], parts[1]))
                  else if (parts.length > 1) apply(pasteLines(lines, i, typed))
                  else put(lines.map((x, k) => (k === i ? { ...x, text: cleanTyped(typed, x.text) } : x)))
                }}
                className={cn(GROWS, "h-full min-w-0 resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground")}
              />
            </div>
            <button
              type="button"
              aria-label={`Remove ${isRunwayLine ? `the ${mark} line` : `line ${i + 1}`}`}
              // The keyboard stays up for the next line.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const was = lines
                const left = dropLine(lines, i)
                apply({ lines: left.length ? left : [{ head: "", text: "" }], at: Math.max(0, Math.min(i, left.length - 1)), caret: left[Math.min(i, left.length - 1)]?.text.length ?? 0 })
                if (!l.text.trim()) return
                const restore = commitRef.current
                showUndoToast(`${mark ? `${mark} line` : "Line"} removed`, () => {
                  const text = settledText(was)
                  setLines((now) => (now ? was : now))
                  setDraft(text)
                  restore(text)
                })
              }}
              className="flex h-11 items-center justify-center text-muted-foreground press-fade"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )
      })}
      <div className="flex items-center gap-1.5 pt-1.5">
        <div role="group" aria-label="Add a line" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scrollbar-hide">
          {[...first, ...offered.filter((r) => !first.includes(r))].map((r) => (
            <button key={r} type="button" aria-label={`Add a line for runway ${r}`} onMouseDown={(e) => e.preventDefault()} onClick={() => add((at) => addRunwayLine(lines, r, at))} className={chip}>
              + {r}
            </button>
          ))}
          <button type="button" aria-label="Add a line" onMouseDown={(e) => e.preventDefault()} onClick={() => add(() => addLine(lines))} className={chip}>
            + Line
          </button>
          {!runways && (
            <button type="button" aria-label="Number this line" onMouseDown={(e) => e.preventDefault()} onClick={() => add((at) => numbered(lines, at))} className={chip}>
              1.
            </button>
          )}
        </div>
        <button type="button" onClick={() => (document.activeElement as HTMLElement | null)?.blur()} onMouseDown={(e) => e.preventDefault()} className="control-surface control-surface-primary h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold">
          Done
        </button>
      </div>
    </div>
  )
}

/** Words pasted into a line lose what cannot be seen in them; a space just typed at its end stays. */
const cleanTyped = (next: string, was: string) => (next.length > was.length + 1 ? cleanPaste(next) + (/ $/.test(next) ? " " : "") : next)

/** Where in the note a tap landed: the word under it, else the end of what is shown. */
function caretAt(e: React.MouseEvent, fallback: number): number {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
  const range = "caretPositionFromPoint" in document ? null : (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(e.clientX, e.clientY)
  const pos = doc.caretPositionFromPoint?.(e.clientX, e.clientY)
  const node = pos?.offsetNode ?? range?.startContainer
  const offset = pos?.offset ?? range?.startOffset ?? 0
  const run = node?.parentElement?.closest<HTMLElement>("[data-at]")
  if (run && node?.nodeType === Node.TEXT_NODE && e.currentTarget.contains(run)) return Number(run.dataset.at) + (run.dataset.whole ? run.textContent!.length : offset)
  // Beside the words of a line: the end of that line.
  const line = (e.target as HTMLElement).closest<HTMLElement>("[data-end]")
  return line ? Number(line.dataset.end) : fallback
}

/** A run of the note's words, knowing where it is in the note (`caretAt`); its frequencies bold. */
function Run({ text, at, className }: { text: string; at: number; className?: string }) {
  const runs = atFrequencies(text)
  return (
    <>
      {runs.map((t, i) => {
        return t === "" ? null : (
          <span key={i} data-at={at + runs.slice(0, i).join("").length} className={cn(className, i % 2 === 1 && "font-semibold tabular-nums")}>
            {t}
          </span>
        )
      })}
    </>
  )
}

/** A taxi route, each taxiway on its own; the runway crossed, and a taxiway closed at the flight's time, the things to look out for. */
function Steps({ steps, closed }: { steps: readonly TaxiStep[]; closed: readonly string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1 py-0.5">
      {steps.map((s, i) => {
        const shut = stepClosed(s, closed)
        return (
          <span key={i} className={cn("text-[15px] font-semibold tabular-nums", s.kind === "cross" ? "px-0.5 text-status-warning" : s.kind === "words" ? "px-0.5 font-normal text-foreground" : s.kind === "note" ? "px-0.5 font-normal text-muted-foreground" : cn("rounded-[7px] bg-card px-2 py-0.5", shut ? "text-status-warning ring-1 ring-inset ring-status-warning" : "text-foreground"))}>
            {s.text}
            {shut && " closed"}
          </span>
        )
      })}
    </span>
  )
}

/** "VMR" over the runway's "6A" is one procedure: read on one line. */
const heads = (l: NoteLine, next: NoteLine | undefined) => l.kind === "text" && next?.kind === "runway" && !next.gap && l.text.length <= 8 && !/[,:;]$/.test(l.text)

/** The note to read, and to tap into. */
function NoteRead({ text, label, placeholder, runway, taxi, closed, className, onEdit }: { text: string; label: string; placeholder?: string; runway?: string | null; taxi: boolean; closed: readonly string[]; className?: string; onEdit: (caret: number) => void }) {
  const { lines, forOne } = React.useMemo(() => {
    const all = noteLayout(text)
    const mine = all.filter((l) => lineFor(l, text, runway) !== "other")
    return { lines: mine, forOne: mine.length < all.length || all.some((l) => lineFor(l, text, runway) === "mine") }
  }, [text, runway])
  const end = (l: NoteLine) => l.at + l.text.length
  const last = lines[lines.length - 1]
  const open = (offset: number) => onEdit(offset)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${label}: ${text.trim() || "none"}. Edit`}
      data-selectable
      data-note
      onClick={(e) => {
        // Words being selected to copy are not a tap.
        if (window.getSelection()?.toString()) return
        open(caretAt(e, last ? end(last) : 0))
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        open(last ? end(last) : 0)
      }}
      className={cn("note-well min-h-11 cursor-text rounded-[10px] px-3 py-2.5 text-[15px] leading-snug text-foreground", className)}
    >
      {lines.length === 0 ? (
        <span className="text-muted-foreground">{placeholder}</span>
      ) : (
        lines.map((l, i) => {
          const before = lines[i - 1]
          if (forOne && before && heads(before, l)) return null
          // Under a runway one taxiway is the route ("23: A4").
          const steps = taxi && taxiSteps(l.text, l.kind === "runway" ? 1 : 2)
          const words = steps ? (
            <Steps steps={steps} closed={closed} />
          ) : (
            <>
              {l.subject > 0 && <Run text={l.text.slice(0, l.subject)} at={l.at} className="font-semibold" />}
              <Run text={l.text.slice(l.subject)} at={l.at + l.subject} />
            </>
          )
          const under = forOne && heads(l, lines[i + 1]) ? lines[i + 1] : null
          // Read for one runway, its label is the page's own heading.
          const bare = l.kind === "text" || (l.kind === "runway" && forOne)
          return bare ? (
            <p key={i} data-end={end(under ?? l)} className={cn("break-words", i > 0 && "mt-1", l.gap && "mt-2.5")}>
              {words}
              {under && (
                <>
                  {" "}
                  <Run text={under.text} at={under.at} />
                </>
              )}
            </p>
          ) : (
            <p
              key={i}
              data-end={end(l)}
              className={cn("grid gap-x-2 break-words", l.kind === "runway" ? "grid-cols-[minmax(2rem,auto)_minmax(0,1fr)]" : "grid-cols-[minmax(0.875rem,auto)_minmax(0,1fr)]", i > 0 && l.mark && "mt-1", l.gap && "mt-2.5")}
            >
              <span className={cn("tabular-nums", l.kind === "runway" ? cn("font-semibold", steps && "py-1") : "text-muted-foreground")}>{l.mark}</span>
              <span className="min-w-0">{l.text ? words : <span className="text-muted-foreground">—</span>}</span>
            </p>
          )
        })
      )}
    </div>
  )
}
