"use client"

import { SEARCH_INPUT_PROPS } from "@/lib/utils/input-props"
import { useCallback, useEffect, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import { GlassContainer } from "@/components/ui/glass-container"
import { setHeaderSearch } from "@/lib/layout/header-chrome"

interface GlassSearchButtonProps {
  isOpen: boolean
  onToggle: () => void
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

/** Keep focus in the field: a press on a control beside it must not blur it. */
const holdFocus = (e: React.SyntheticEvent) => e.preventDefault()

/**
 * The header's search (the owner, Dec 2026, after the Claude app). The LEFT-
 * MOST of a page's actions, in three states:
 *
 * | State | Looks | |
 * |---|---|---|
 * | idle | a 44px glass circle with the icon | a tap starts editing |
 * | editing | the field takes the WHOLE bar; the drawer turns into ← (it closes the search); the other actions and the title step aside | filters as it is typed |
 * | applied | the keyboard gone, the field a little shorter with its ×; the drawer and the other actions back | a tap edits again; × clears and closes |
 *
 * Enter (or the keyboard going away) leaves editing: with text it is
 * APPLIED, empty it closes. The page owns `isOpen` (open = editing or
 * applied) and the text; the editing half is this control's. The layout is
 * the header grid's (`.header-bar-grid-main:has([data-search-mode])` in
 * globals.css); the leading ← reads `setHeaderSearch`.
 */
export function GlassSearchButton({
  isOpen,
  onToggle,
  value,
  onChange,
  placeholder = "Search…",
}: GlassSearchButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Open is the page's; applied (out of editing, text kept) is this
  // control's, and a search that closes forgets it.
  const [applied, setApplied] = useState(false)
  const [prevOpen, setPrevOpen] = useState(isOpen)
  if (prevOpen !== isOpen) {
    setPrevOpen(isOpen)
    if (!isOpen) setApplied(false)
  }
  const mode = !isOpen ? null : applied ? "applied" : "editing"

  // Opened (by the icon, or a shortcut): into the field at once — a frame
  // later, once it is laid out in the bar, or iOS refuses to raise the
  // keyboard for a box of no width.
  const opened = mode !== null
  useEffect(() => {
    if (!opened) return
    const id = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(id)
  }, [opened])

  const close = useCallback(() => {
    inputRef.current?.blur()
    setApplied(false)
    onChange("")
    if (isOpen) onToggle()
  }, [isOpen, onChange, onToggle])

  // The leading slot's ← and the title's state follow this one.
  const tokenRef = useRef<symbol | null>(null)
  useEffect(() => {
    const token = (tokenRef.current ??= Symbol("search"))
    setHeaderSearch(token, { editing: mode === "editing", active: mode !== null, close })
  }, [mode, close])
  useEffect(() => {
    const token = tokenRef.current
    return () => {
      if (token) setHeaderSearch(token, null)
    }
  }, [])

  /** Out of editing: applied with text, closed without. */
  const finishEditing = useCallback(() => {
    if (!isOpen) return
    if (value.trim()) setApplied(true)
    else close()
  }, [isOpen, value, close])

  return (
    <div
      // `data-search-mode` is what the header grid lays itself out by.
      data-search-mode={mode ?? undefined}
      className="min-w-0"
      style={{
        // Open, it takes the room the grid gives the actions' cell; idle it
        // is exactly as wide as it is tall, so it is a circle like its
        // neighbours.
        flex: mode ? "1 1 0%" : "none",
        width: mode ? undefined : 44,
      }}
    >
      {/* A header control, so it sits in the ChromeFade band — see overBlur. */}
      <GlassContainer cornerRadius={22} overBlur>
        <div className="relative flex h-11 items-center">
          {mode === null ? (
            <button
              type="button"
              onClick={onToggle}
              aria-label="Search"
              aria-expanded={false}
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center"
            >
              <Search className="h-5 w-5" />
            </button>
          ) : (
            <div className="flex w-full min-w-0 items-center gap-2 pl-3.5 pr-3">
              <Search className="h-[18px] w-[18px] flex-shrink-0 text-[var(--on-glass-icon)]" aria-hidden />
              <input
                ref={inputRef}
                type="text"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onFocus={() => setApplied(false)}
                onBlur={finishEditing}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    // The keyboard goes; blur does the rest.
                    e.currentTarget.blur()
                  } else if (e.key === "Escape") {
                    e.preventDefault()
                    close()
                  }
                }}
                enterKeyHint="search"
                placeholder={placeholder}
                aria-label={placeholder}
                {...SEARCH_INPUT_PROPS}
                className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[var(--on-glass-muted)]"
              />
              {value && (
                <button
                  type="button"
                  onPointerDown={holdFocus}
                  onMouseDown={holdFocus}
                  onClick={close}
                  aria-label="Clear search"
                  // The icon is 16px; the padding takes the target to 32 and
                  // the negative margin keeps the icon where it was.
                  className="-m-2 flex-shrink-0 p-2 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </GlassContainer>
    </div>
  )
}
