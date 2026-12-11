"use client"

import { SEARCH_INPUT_PROPS } from "@/lib/utils/input-props"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Search, X } from "lucide-react"
import { setHeaderSearch } from "@/lib/layout/header-chrome"
import { pressAction } from "@/components/ui/header-controls"

interface HeaderSearchProps {
  isOpen: boolean
  onToggle: () => void
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

/**
 * How long the field takes to grow or shrink. It was 900ms (the owner's
 * "approximately 1 sec"), then "reduce timing so it feels smooth while not
 * too slow" (Dec 2026).
 */
const SEARCH_RESIZE_MS = 340
const SEARCH_EASE = "cubic-bezier(0.2, 0, 0, 1)"
/** The field's corner — the 44px control's own radius. */
const R = 22

type Box = { left: number; top: number; width: number; height: number }
/** The ghost of the field as it was, shrinking into where it now is. */
type Ghost = { box: Box; from: Box; to: Box; mode: "editing" | "applied"; value: string; key: number }

const contains = (outer: Box, inner: Box) =>
  inner.left >= outer.left - 1 && inner.left + inner.width <= outer.left + outer.width + 1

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
  const mode: "editing" | "applied" | null = !isOpen ? null : applied ? "applied" : "editing"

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
    // Not `setApplied(false)` here: if the page's toggle lands a render
    // later, that commit read as applied → EDITING, the field grew to the
    // whole bar and then closed from there. A search that closes forgets
    // `applied` by itself (`prevOpen` above).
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

  // The field GROWS out of where it is and SHRINKS back into where it goes,
  // on BOTH sides at once (the owner, Dec 2026: "expand from present
  // position … to the left and right", "collapse from the right and left back
  // into button"). The layout changes at once; what moves is a CLIP:
  //
  // - growing (the new box holds the old one): the real field is clipped to
  //   the old box and the clip opens to its own — out to both sides;
  // - shrinking: a GHOST of the field as it was (fixed, over the bar) closes
  //   its clip onto the new box while the real one waits under it, hidden.
  //
  // Clip-path only, on the compositor's side of things: no width is
  // animated, so nothing reflows per frame. The boxes are read in a layout
  // effect (after the commit, before paint) and in a ResizeObserver.
  const wrapRef = useRef<HTMLDivElement>(null)
  const lastBox = useRef<Box | null>(null)
  const lastMode = useRef(mode)
  const lastValue = useRef(value)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const ghostKey = useRef(0)
  const readBox = (el: HTMLElement): Box => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  }
  useLayoutEffect(() => {
    const el = wrapRef.current
    const prevMode = lastMode.current
    const prevValue = lastValue.current
    lastMode.current = mode
    lastValue.current = value
    if (!el || prevMode === mode) return
    const from = lastBox.current
    const to = readBox(el)
    lastBox.current = to
    if (!from || prefersReducedMotion()) return
    el.getAnimations().forEach((a) => a.cancel())
    if (contains(to, from)) {
      // Grow: from the old box, out to both sides.
      const l = Math.max(0, from.left - to.left)
      const r = Math.max(0, to.left + to.width - (from.left + from.width))
      el.animate(
        [{ clipPath: `inset(0px ${r}px 0px ${l}px round ${R}px)` }, { clipPath: `inset(0px 0px 0px 0px round ${R}px)` }],
        { duration: SEARCH_RESIZE_MS, easing: SEARCH_EASE },
      )
    } else if (prevMode) {
      // Shrink: the field as it was closes onto where it now is. The ghost
      // spans both boxes (the button can sit a few px past the field's
      // applied edge) and starts clipped to the old one.
      const left = Math.min(from.left, to.left)
      const right = Math.max(from.left + from.width, to.left + to.width)
      setGhost({
        box: { left, top: from.top, width: right - left, height: from.height },
        from,
        to,
        mode: prevMode,
        value: prevValue,
        key: ++ghostKey.current,
      })
    }
  }, [mode, value])
  // The box at rest, for the next change to start from (a resize, a page
  // whose actions came in late).
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      lastBox.current = readBox(el)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const ghostRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const g = ghostRef.current
    if (!ghost || !g) return
    const { box, from, to } = ghost
    const inset = (b: Box) =>
      `inset(0px ${Math.max(0, box.left + box.width - (b.left + b.width))}px 0px ${Math.max(0, b.left - box.left)}px round ${R}px)`
    const anim = g.animate(
      [{ clipPath: inset(from) }, { clipPath: inset(to) }],
      { duration: SEARCH_RESIZE_MS, easing: SEARCH_EASE, fill: "forwards" },
    )
    const done = () => setGhost((cur) => (cur?.key === ghost.key ? null : cur))
    anim.onfinish = done
    anim.oncancel = done
    return () => anim.cancel()
  }, [ghost])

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
        // Under the ghost while it closes onto this box.
        opacity: ghost ? 0 : undefined,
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
                // On the PRESS (`pressAction`): one tap clears and closes a
                // focused search — on the click, the press's blur got there
                // first.
                onPointerDown={(e) => pressAction(close)(e)}
                onMouseDown={holdFocus}
                onClick={(e) => { if (e.detail === 0) close() }}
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
      {ghost &&
        createPortal(
          <div
            ref={ghostRef}
            aria-hidden
            className="header-control pointer-events-none fixed z-[100]"
            style={{ left: ghost.box.left, top: ghost.box.top, width: ghost.box.width, height: ghost.box.height }}
          >
            {ghost.from.width > 60 ? (
              <div
                className="flex min-w-0 items-center gap-2 pl-3.5 pr-3"
                style={{ marginLeft: ghost.from.left - ghost.box.left, width: ghost.from.width }}
              >
                <Search className="h-[18px] w-[18px] flex-shrink-0 text-muted-foreground" />
                <span className={ghost.value ? "min-w-0 flex-1 truncate text-base" : "min-w-0 flex-1 truncate text-base text-muted-foreground"}>
                  {ghost.value || placeholder}
                </span>
                {ghost.value && <X className="h-4 w-4 flex-shrink-0 text-muted-foreground" />}
              </div>
            ) : (
              <div className="flex h-11 w-11 items-center justify-center" style={{ marginLeft: ghost.from.left - ghost.box.left }}>
                <Search className="h-5 w-5" />
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
