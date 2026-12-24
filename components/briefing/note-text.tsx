"use client"

/**
 * A text the pilot writes — sector info, an airport's notes, what to remember
 * of a colleague, a frequency.
 *
 * Until it is tapped it is READ (`NoteRead`): lists hang, each runway stands
 * in the margin with its line beside it, frequencies are bold (`noteLayout` —
 * the words are the pilot's, unchanged). A tap on a word opens the field with
 * the caret at that word, the text as it was typed, and under it what is slow
 * to type on a phone: the airport's runways, or a list — and Done. It was a
 * bare text box in either state (the owner, 24 Dec 2026: "make notes pleasant
 * to edit, easy to use, easy to read").
 *
 * It keeps its own draft while being edited, so a sync landing underneath
 * cannot overwrite a word being typed, and commits on leaving and after a
 * pause. A note emptied has an Undo, since a note is in no Bin.
 */

import * as React from "react"
import { flushSync } from "react-dom"
import { atFrequencies, lineFor, noteLayout } from "@/lib/briefing/note-layout"
import { cleanPaste, continueList, runwayLabels, withListMark, withRunway, type Typed } from "@/lib/briefing/note-typing"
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

export function NoteText({
  value,
  onCommit,
  placeholder,
  label,
  className,
  single = false,
  runway,
  runways,
}: {
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  label: string
  className?: string
  /** One line, always a field — Enter does not break the line. */
  single?: boolean
  /** The runway it is read for: its lines are lit, the others quiet. */
  runway?: string | null
  /** The airport's runway ends (and its other notes, to read them from): their labels are offered while typing. */
  runways?: { ends: readonly string[]; others?: readonly (string | undefined)[] }
}) {
  const [draft, setDraft] = React.useState(value)
  const [editing, setEditing] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitRef = React.useRef(onCommit)
  React.useEffect(() => {
    commitRef.current = onCommit
  })
  const fieldRef = React.useRef<HTMLTextAreaElement>(null)
  /** The text as the field was entered — what an emptied note goes back to. */
  const enteredRef = React.useRef(value)
  /** Where the caret goes once a text changed for the pilot is in the field. */
  const caretRef = React.useRef<number | null>(null)
  const pastedRef = React.useRef(false)
  const closing = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  // The record moved underneath (another device, an import) and the pilot is not typing here.
  const [seen, setSeen] = React.useState(value)
  if (value !== seen && !editing) {
    setSeen(value)
    setDraft(value)
  }
  const flush = React.useCallback(
    (next: string) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      if (next !== value) commitRef.current(next)
    },
    [value],
  )
  // Leaving with words not yet committed COMMITS them: a system Back takes the
  // page away with no blur, and the last second of typing went with it.
  const draftRef = React.useRef(draft)
  React.useEffect(() => {
    draftRef.current = draft
  }, [draft])
  React.useEffect(
    () => () => {
      if (closing.current) clearTimeout(closing.current)
      if (!timer.current) return
      clearTimeout(timer.current)
      timer.current = null
      commitRef.current(draftRef.current)
    },
    [],
  )
  React.useLayoutEffect(() => {
    if (caretRef.current === null) return
    fieldRef.current?.setSelectionRange(caretRef.current, caretRef.current)
    caretRef.current = null
  }, [draft])
  const change = (next: string) => {
    setDraft(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => flush(next), 900)
  }
  const put = (t: Typed) => {
    caretRef.current = t.caret
    change(t.text)
  }
  const tapped = (to: (text: string, caret: number) => Typed) => {
    haptic("tick")
    put(to(draft, fieldRef.current?.selectionStart ?? draft.length))
  }
  /** Into the field inside the tap itself — iOS raises its keyboard only then. */
  const edit = (caret: number) => {
    flushSync(() => setEditing(true))
    fieldRef.current?.focus({ preventScroll: true })
    fieldRef.current?.setSelectionRange(caret, caret)
  }

  if (!single && !editing) return <NoteRead text={draft} label={label} placeholder={placeholder} runway={runway} className={className} onEdit={edit} />

  const chips = runways
    ? runwayLabels(runways.ends, draft, runways.others).map((r) => ({ key: r, face: r, label: `Add runway ${r}`, to: (t: string, at: number) => withRunway(t, at, r) }))
    : [
        { key: "number", face: "1.", label: "Numbered list", to: (t: string, at: number) => withListMark(t, at, "number") },
        { key: "bullet", face: "•", label: "Bulleted list", to: (t: string, at: number) => withListMark(t, at, "bullet") },
      ]
  const text = "block w-full leading-snug [grid-area:1/1] whitespace-pre-wrap break-words"
  const field = (
    <div className={cn("grid text-[14px]", className, !single && "text-base text-foreground")}>
      <div aria-hidden className={cn(text, "invisible")}>
        {draft}{" "}
      </div>
      <textarea
        ref={fieldRef}
        aria-label={label}
        placeholder={placeholder}
        rows={1}
        value={draft}
        onFocus={() => {
          if (closing.current) clearTimeout(closing.current)
          setEditing(true)
          enteredRef.current = draft
        }}
        onBlur={(e) => {
          flush(draft)
          // The app went to the background, to copy something from another: the
          // field is still the pilot's when they come back.
          if (document.activeElement === e.currentTarget) return
          closing.current = setTimeout(() => setEditing(false), CLOSE_AFTER_MS)
          const was = enteredRef.current
          if (draft.trim() || was.trim().length < WORTH_UNDOING) return
          const restore = commitRef.current
          showUndoToast(`${label} cleared`, () => {
            // In the field too: a list slow to re-read never said it was empty in between.
            setDraft(was)
            restore(was)
          })
        }}
        onKeyDown={(e) => {
          // Out of the field, not out of the card or panel it is in.
          if (e.key === "Escape") {
            e.preventDefault()
            e.currentTarget.blur()
          }
          if (single && e.key === "Enter") {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onPaste={() => {
          pastedRef.current = true
        }}
        onChange={(e) => {
          const { value: typed, selectionStart: caret } = e.target
          const pasted = pastedRef.current
          pastedRef.current = false
          if (single) return change((pasted ? cleanPaste(typed) : typed).replace(/\n/g, " "))
          if (pasted) return put({ text: cleanPaste(typed), caret: cleanPaste(typed.slice(0, caret)).length })
          const listed = continueList(draft, typed, caret)
          if (listed) put(listed)
          else change(typed)
        }}
        className={cn(text, "h-full min-w-0 resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted-foreground")}
      />
    </div>
  )
  if (single) return field
  return (
    <div className="-mx-2.5 my-0.5 rounded-[12px] bg-secondary/60 px-2.5 py-2 ring-1 ring-primary/40">
      {field}
      <div className="mt-2 flex items-center gap-1.5">
        <div role="group" aria-label={runways ? "Add a runway" : "Add a list"} className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scrollbar-hide">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={c.label}
              // The field keeps the focus, and with it the keyboard.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => tapped(c.to)}
              className="control-surface h-9 min-w-10 shrink-0 rounded-full px-3 text-[13px] font-medium tabular-nums text-foreground"
            >
              {c.face}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => fieldRef.current?.blur()} className="control-surface control-surface-primary h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold">
          Done
        </button>
      </div>
    </div>
  )
}

/** Where in the note a tap landed: the word under it, else the end of the line it was beside. */
function caretAt(e: React.MouseEvent, text: string): number {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
  const range = "caretPositionFromPoint" in document ? null : (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(e.clientX, e.clientY)
  const pos = doc.caretPositionFromPoint?.(e.clientX, e.clientY)
  const node = pos?.offsetNode ?? range?.startContainer
  const offset = pos?.offset ?? range?.startOffset ?? 0
  const run = node?.parentElement?.closest<HTMLElement>("[data-at]")
  if (run && node?.nodeType === Node.TEXT_NODE && e.currentTarget.contains(run)) return Math.min(text.length, Number(run.dataset.at) + offset)
  return text.length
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

/** The note to read, and to tap into. */
function NoteRead({ text, label, placeholder, runway, className, onEdit }: { text: string; label: string; placeholder?: string; runway?: string | null; className?: string; onEdit: (caret: number) => void }) {
  const lines = React.useMemo(() => noteLayout(text), [text])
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
        onEdit(caretAt(e, text))
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        onEdit(text.length)
      }}
      className={cn("min-h-7 cursor-text rounded-[8px] text-[14px] leading-snug text-foreground", className)}
    >
      {lines.length === 0 ? (
        <span className="text-muted-foreground">{placeholder}</span>
      ) : (
        lines.map((l, i) => {
          const whose = lineFor(l, text, runway)
          const quiet = whose === "other" && "text-muted-foreground"
          const words = (
            <>
              {l.subject > 0 && <Run text={l.text.slice(0, l.subject)} at={l.at} className="font-semibold" />}
              <Run text={l.text.slice(l.subject)} at={l.at + l.subject} />
            </>
          )
          return l.kind === "text" ? (
            <p key={i} className={cn("break-words", i > 0 && "mt-1", l.gap && "mt-2.5")}>
              {words}
            </p>
          ) : (
            <p
              key={i}
              className={cn(
                "grid gap-x-2 break-words",
                l.kind === "runway" ? "grid-cols-[minmax(2rem,auto)_minmax(0,1fr)]" : "grid-cols-[minmax(0.875rem,auto)_minmax(0,1fr)]",
                i > 0 && l.mark && "mt-1",
                l.gap && "mt-2.5",
                whose === "mine" && "-mx-1.5 rounded-[6px] bg-primary/12 px-1.5 py-0.5",
                quiet,
              )}
            >
              <span className={cn("tabular-nums", l.kind === "runway" ? "font-semibold" : "text-muted-foreground")}>{l.mark}</span>
              <span className="min-w-0">{l.text ? words : <span className="text-muted-foreground">—</span>}</span>
            </p>
          )
        })
      )}
    </div>
  )
}
