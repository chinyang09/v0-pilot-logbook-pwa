"use client"

/**
 * A text the pilot writes into a briefing — sector info, a frequency, an
 * airport's notes. It grows with what is typed (a CSS mirror in the same grid
 * cell, never a `scrollHeight` read), keeps its own draft while focused so a
 * sync landing underneath cannot overwrite a word being typed, and commits on
 * blur and after a pause.
 *
 * It helps with the typing (`note-typing.ts`): a numbered or bulleted list
 * goes on by itself, a runway's label is a tap (`runways`), pasted text loses
 * its invisible characters — and a note emptied has an Undo, since a note is
 * in no Bin.
 */

import * as React from "react"
import { cleanPaste, continueList, runwayLabels, withRunway, type Typed } from "@/lib/briefing/note-typing"
import { haptic } from "@/lib/utils/haptics"
import { showUndoToast } from "@/lib/utils/undo-toast"
import { cn } from "@/lib/utils"

/** Shorter than this is typed again sooner than an Undo is reached. */
const WORTH_UNDOING = 8

export function NoteText({
  value,
  onCommit,
  placeholder,
  label,
  className,
  single = false,
  paint,
  runways,
}: {
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  label: string
  className?: string
  /** One line — Enter does not break the line. */
  single?: boolean
  /**
   * How the text is DRAWN while nobody is typing in it (a runway's lines lit):
   * the mirror under the field shows it and the field's own text steps aside.
   * It must keep every character and every width — colour and wash only.
   */
  paint?: (text: string) => React.ReactNode
  /** The airport's runway ends (and its other notes, to read them from): their labels are offered while typing. */
  runways?: { ends: readonly string[]; others?: readonly (string | undefined)[] }
}) {
  const fieldRef = React.useRef<HTMLTextAreaElement>(null)
  /** The text as the field was entered — what an emptied note goes back to. */
  const enteredRef = React.useRef(value)
  /** Where the caret goes once a text changed for the pilot is in the field. */
  const caretRef = React.useRef<number | null>(null)
  const pastedRef = React.useRef(false)
  const [draft, setDraft] = React.useState(value)
  const [focused, setFocused] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const commitRef = React.useRef(onCommit)
  React.useEffect(() => {
    commitRef.current = onCommit
  })
  // The record moved underneath (another device, an import) and the pilot is not typing here.
  const [seen, setSeen] = React.useState(value)
  if (value !== seen && !focused) {
    setSeen(value)
    setDraft(value)
  }
  const flush = React.useCallback((next: string) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (next !== value) commitRef.current(next)
  }, [value])
  // Leaving with words not yet committed COMMITS them: a system Back takes the
  // page away with no blur, and the last second of typing went with it.
  const draftRef = React.useRef(draft)
  React.useEffect(() => {
    draftRef.current = draft
  }, [draft])
  React.useEffect(() => () => {
    if (!timer.current) return
    clearTimeout(timer.current)
    timer.current = null
    commitRef.current(draftRef.current)
  }, [])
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
  const labels = runways && focused ? runwayLabels(runways.ends, draft, runways.others) : []
  const painted = !!paint && !focused && draft !== ""
  const text = "block w-full leading-snug [grid-area:1/1] whitespace-pre-wrap break-words"
  const field = (
    <div className={cn("grid text-[14px]", className)}>
      <div aria-hidden className={cn(text, painted ? "text-foreground" : "invisible")}>
        {painted ? paint(draft) : draft}
        {" "}
      </div>
      <textarea
        ref={fieldRef}
        aria-label={label}
        placeholder={placeholder}
        rows={1}
        value={draft}
        onFocus={() => {
          setFocused(true)
          enteredRef.current = draft
        }}
        onBlur={() => {
          setFocused(false)
          flush(draft)
          const was = enteredRef.current
          if (draft.trim() || was.trim().length < WORTH_UNDOING) return
          const restore = commitRef.current
          showUndoToast(`${label} cleared`, () => restore(was))
        }}
        onKeyDown={(e) => {
          // Out of the field, not out of the card or panel it is in.
          if (e.key === "Escape") {
            e.preventDefault()
            e.currentTarget.blur()
          }
          if (single && e.key === "Enter") {
            e.preventDefault()
            ;(e.target as HTMLTextAreaElement).blur()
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
        className={cn(text, "h-full min-w-0 resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground", painted ? "text-transparent" : "text-foreground")}
      />
    </div>
  )
  if (!runways) return field
  return (
    <>
      {field}
      {labels.length > 0 && (
        <div role="group" aria-label="Add a runway" className="-mr-4 mt-1.5 flex gap-1.5 overflow-x-auto pr-4 scrollbar-hide">
          {labels.map((r) => (
            <button
              key={r}
              type="button"
              aria-label={`Add runway ${r}`}
              // The field keeps the focus, and with it the keyboard.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("tick")
                put(withRunway(draft, fieldRef.current?.selectionStart ?? draft.length, r))
              }}
              className="control-surface h-9 shrink-0 rounded-full px-3 text-[13px] font-medium tabular-nums text-foreground"
            >
              {r}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
