"use client"

import { SEARCH_INPUT_PROPS } from "@/lib/utils/input-props"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import { setHeaderSearch } from "@/lib/layout/header-chrome"

interface HeaderSearchProps {
  isOpen: boolean
  onToggle: () => void
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

/** How long the field takes to grow or shrink (the owner: "approximately 1 sec"). */
const SEARCH_RESIZE_MS = 900

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

/** Keep focus in the field: a press on a control beside it must not blur it. */
const holdFocus = (e: React.SyntheticEvent) => e.preventDefault()

/**
 * The header's search (the owner, Dec 2026, after the Claude app). The LEFT-
 * MOST of a page's actions, in three states:
 *
 * | State | Looks | |
 * |---|---|---|
 * | idle | a 44px button with the icon, joined with the other actions | a tap starts editing |
 * | editing | the field takes the WHOLE bar; the drawer turns into ← (it closes the search); the other actions and the title step aside | filters as it is typed |
 * | applied | the keyboard gone, the field a little shorter with its ×; the drawer and the other actions back | a tap edits again; × clears and closes |
 *
 * Enter (or the keyboard going away) leaves editing: with text it is
 * APPLIED, empty it closes. The page owns `isOpen` (open = editing or
 * applied) and the text; the editing half is this control's. The layout is
 * the header grid's (`.header-bar-grid-main:has([data-search-mode])` in
 * globals.css); the leading ← reads `setHeaderSearch`.
 */
export function HeaderSearch({
  isOpen,
  onToggle,
  value,
  onChange,
  placeholder = "Search…",
}: HeaderSearchProps) {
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

  // The field GROWS and SHRINKS over ~a second (the owner, Dec 2026:
  // "progressively expand and collapse"). The layout changes at once; the
  // wrapper's width is then animated from where it was to where it is, read
  // in a ResizeObserver (after layout, before paint — no flash, no forced
  // layout). A change of mode first cancels a resize still running, so the
  // next one starts from the width on screen.
  const wrapRef = useRef<HTMLDivElement>(null)
  const modeRef = useRef(mode)
  const animRef = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    if (modeRef.current === mode) return
    modeRef.current = mode
    animRef.current?.cancel()
    animRef.current = null
  }, [mode])
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    let lastW: number | null = null
    let lastMode = modeRef.current
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.borderBoxSize?.[0]?.inlineSize ?? el.offsetWidth
      const changed = modeRef.current !== lastMode
      lastMode = modeRef.current
      if (changed && lastW !== null && Math.abs(w - lastW) > 1 && !prefersReducedMotion()) {
        const closing = modeRef.current === null
        // Closing, the bar keeps the search's layout until the field is a
        // circle again, or the actions coming back would push past the row.
        if (closing) el.setAttribute("data-search-closing", "")
        const from = lastW
        const anim = el.animate(
          [
            { flexGrow: 0, flexShrink: 1, flexBasis: `${from}px`, width: `${from}px` },
            { flexGrow: 0, flexShrink: 1, flexBasis: `${w}px`, width: `${w}px` },
          ],
          { duration: SEARCH_RESIZE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
        )
        animRef.current = anim
        const done = () => {
          if (animRef.current === anim) animRef.current = null
          el.removeAttribute("data-search-closing")
        }
        anim.onfinish = done
        anim.oncancel = done
      }
      lastW = w
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div
      ref={wrapRef}
      // `data-search-mode` is what the header grid lays itself out by; idle
      // the search is one of the joined action buttons (`data-hc`).
      data-search-mode={mode ?? undefined}
      data-hc={mode ? undefined : ""}
      className="header-control min-w-0"
      style={{
        // Open, it takes the room the grid gives the actions' cell; idle it
        // is exactly as wide as it is tall, like its neighbours.
        flex: mode ? "1 1 0%" : "none",
        width: mode ? undefined : 44,
      }}
    >
      <div className="relative flex h-11 w-full min-w-0 items-center">
        {mode === null ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Search"
            aria-expanded={false}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <Search className="h-5 w-5" />
          </button>
        ) : (
          <div className="flex w-full min-w-0 items-center gap-2 pl-3.5 pr-3">
            <Search className="h-[18px] w-[18px] flex-shrink-0 text-muted-foreground" aria-hidden />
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
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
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
    </div>
  )
}
