"use client"

import { SEARCH_INPUT_PROPS } from "@/lib/utils/input-props"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Search, X } from "lucide-react"
import { setHeaderSearch } from "@/lib/layout/header-chrome"
import { HEADER_EASE, HEADER_MOTION_MS } from "@/lib/motion"

interface HeaderSearchProps {
  isOpen: boolean
  onToggle: () => void
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /**
   * How many rows the text matched, shown beside it while there is text
   * ("12 flights"), so a search says at once whether it found what was meant
   * (the audit, 21 Dec 2026). Leave out where a page has no count to give.
   */
  count?: { n: number; one: string; many: string }
}

/**
 * How long the field takes to grow or shrink: the header's one clock
 * (`HEADER_MOTION_MS`, 260ms on the panel curve — the motion rules), which the panel
 * scrolling the title into the bar runs on too.
 */
const SEARCH_RESIZE_MS = HEADER_MOTION_MS
/** The other actions fade out as the field starts to grow (~50ms in the
 *  Claude app), and back in from the middle of its shrink. */
const ACTIONS_OUT_MS = 60
const SEARCH_EASE = HEADER_EASE
/** The field's corner — the 44px control's own radius. */
const R = 22

type Box = { left: number; top: number; width: number; height: number }
/** The ghost of the field as it was, shrinking into where it now is. */
type Ghost = { box: Box; from: Box; to: Box; toIdle: boolean; value: string; key: number }
/** An action beside the search, as it stood at rest — to fade out in place. */
type Beside = { el: HTMLElement; box: Box; radius: string }

const contains = (outer: Box, inner: Box) =>
  inner.left >= outer.left - 1 && inner.left + inner.width <= outer.left + outer.width + 1

/**
 * The field GROWS and SHRINKS as a SKIN, by transforms only (Dec 2026). It
 * was a `clip-path` animation: Blink runs that on the compositor, so the
 * owner's Pixel was smooth, but WebKit runs it on the main thread,
 * repainting the field every frame while the page is busy with the same tap
 * — janky on the iPad beside animations that are transforms. The skin is
 * the same shape on every engine (One look on every platform): two round
 * ends that MOVE and a straight middle that STRETCHES, so no corner is ever
 * scaled.
 *
 * Drawn inside `host` (whose box is `frame`),
 * going from the box `from` to the box `to` (both in the page's coordinates)
 * — two `R` round ends that MOVE and a straight middle that STRETCHES, so no
 * corner is ever scaled. Transforms only. The host's own fill is lifted
 * while the skin draws it; both are put back when it ends. Returns the
 * middle's animation (its end is the skin's) and a stop.
 */
function animateSkin(
  host: HTMLElement,
  frame: Box,
  from: Box,
  to: Box,
  timing: KeyframeAnimationOptions,
): { anim: Animation; stop: () => void } {
  const skin = document.createElement("div")
  skin.setAttribute("aria-hidden", "true")
  // Under the host's content and over its (lifted) fill: the host is a
  // stacking context while it moves (the open field's z-index, the ghost's).
  Object.assign(skin.style, { position: "absolute", inset: "0", zIndex: "-1", pointerEvents: "none" })
  const piece = (css: Partial<CSSStyleDeclaration>) => {
    const el = document.createElement("div")
    Object.assign(el.style, {
      position: "absolute",
      top: "0",
      height: "100%",
      backgroundColor: "var(--chrome-control)",
      ...css,
    })
    skin.appendChild(el)
    return el
  }
  const W = frame.width
  // The middle runs a pixel under each end, so no seam shows between them.
  const midW = Math.max(1, W - 2 * R + 2)
  const left = piece({ left: "0", width: `${R}px`, borderRadius: `${R}px 0 0 ${R}px` })
  const right = piece({ left: `${W - R}px`, width: `${R}px`, borderRadius: `0 ${R}px ${R}px 0` })
  const mid = piece({ left: `${R - 1}px`, width: `${midW}px`, transformOrigin: "0 50%" })
  const at = (b: Box) => {
    const l = b.left - frame.left
    const w = Math.max(2 * R, b.width)
    return { l, r: l + w - W, s: Math.max(0, w - 2 * R + 2) / midW }
  }
  const a = at(from)
  const b = at(to)
  host.insertBefore(skin, host.firstChild)
  // The host's fill goes and comes back AT ONCE: `.header-control`
  // transitions its background (the tap's tint), and that ran here too — the
  // fill faded out over the skin as it grew and faded back in after it, a
  // blink at both ends on every engine (the owner, Dec 2026: "search bar
  // flashes on mobile too").
  const fill = host.style.backgroundColor
  const transition = host.style.transition
  host.style.transition = "none"
  host.style.backgroundColor = "transparent"
  const t = { ...timing, fill: "forwards" as const }
  const anims = [
    left.animate([{ transform: `translateX(${a.l}px)` }, { transform: `translateX(${b.l}px)` }], t),
    right.animate([{ transform: `translateX(${a.r}px)` }, { transform: `translateX(${b.r}px)` }], t),
  ]
  const anim = mid.animate(
    [{ transform: `translateX(${a.l}px) scaleX(${a.s})` }, { transform: `translateX(${b.l}px) scaleX(${b.s})` }],
    t,
  )
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    anims.forEach((x) => x.cancel())
    skin.remove()
    host.style.backgroundColor = fill
    // Its fill restyled with no transition, then the transition back.
    void getComputedStyle(host).backgroundColor
    host.style.transition = transition
  }
  anim.addEventListener("finish", stop)
  anim.addEventListener("cancel", stop)
  return { anim, stop }
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
}

/** A box, from an element's rect. */
function readBox(el: HTMLElement): Box {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, width: r.width, height: r.height }
}

/** The actions beside the search, as they stand — read at rest (the open
 *  hides them in the same commit), so they can fade out where they were. */
function besideOf(wrap: HTMLElement | null): Beside[] {
  const row = wrap?.parentElement
  if (!row) return []
  return Array.from(row.children)
    .filter((c): c is HTMLElement => c instanceof HTMLElement && c !== wrap && c.hasAttribute("data-hc"))
    .map((el) => ({ el, box: readBox(el), radius: getComputedStyle(el).borderRadius }))
}

/** Open: the actions as they stood fade out where they were (copies — the
 *  real ones are already laid out of the row). The field's grow is the Claude
 *  app's: out of its OWN button on both sides, over the actions as they go. */
function fadeBesideOut(saved: Beside[]): void {
  for (const { el, box, radius } of saved) {
    if (!el.isConnected) continue
    const copy = el.cloneNode(true) as HTMLElement
    copy.removeAttribute("data-hc")
    copy.setAttribute("aria-hidden", "true")
    copy.setAttribute("inert", "")
    Object.assign(copy.style, {
      position: "fixed",
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      margin: "0",
      borderRadius: radius,
      zIndex: "100",
      pointerEvents: "none",
    })
    document.body.appendChild(copy)
    const a = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ACTIONS_OUT_MS, easing: "linear", fill: "forwards" })
    a.onfinish = a.oncancel = () => copy.remove()
  }
}

/** Closed: the actions are back in the row, under the field closing onto its
 *  button; they fade in from the middle of the shrink. */
function fadeBesideIn(wrap: HTMLElement): void {
  for (const { el } of besideOf(wrap)) {
    el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], {
      duration: SEARCH_RESIZE_MS,
    })
  }
}


/**
 * The header's search (the owner, Dec 2026, after the Claude app). The LEFT-
 * MOST of a page's actions, in three states:
 *
 * | State | Looks | |
 * |---|---|---|
 * | idle | a 44px button with the icon, joined with the other actions | a tap starts editing |
 * | editing | the field takes the WHOLE bar; the drawer turns into ← (it closes the search); the other actions and the title step aside | filters as it is typed |
 * | applied | the keyboard gone, the field a little shorter with its ×; the drawer and the other actions back | a tap anywhere on the field edits again; × clears and goes back to editing |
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
  count,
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

  // One close per opening: `close` blurs the field, and the blur's own
  // `finishEditing` closes too — with the same stale `isOpen`, so the page's
  // toggle ran twice and a search closed by a mouse click on ← opened again.
  const closingRef = useRef(false)
  useEffect(() => {
    if (opened) closingRef.current = false
  }, [opened])
  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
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

  /** × clears and keeps the search open, editing (the Claude app: a tap on ×
   *  empties the field and raises the keyboard; ← is what closes). */
  const clear = useCallback(() => {
    onChange("")
    setApplied(false)
    inputRef.current?.focus({ preventScroll: true })
  }, [onChange])

  /** A press on the field anywhere but the input (its magnifier, its
   *  padding): the input keeps its focus — the press would blur it, and an
   *  empty search closes on blur (the owner, Dec 2026: a tap on the search
   *  icon collapsed the bar) — and the click puts the caret in it, so an
   *  applied search goes back to editing. */
  const onFieldPress = (e: React.PointerEvent | React.MouseEvent) => {
    if (e.target === inputRef.current) return
    e.preventDefault()
  }
  const onFieldClick = (e: React.MouseEvent) => {
    if (e.target === inputRef.current || (e.target as HTMLElement).closest("button")) return
    inputRef.current?.focus({ preventScroll: true })
  }

  /** Out of editing: applied with text, closed without. */
  const finishEditing = useCallback(() => {
    if (!isOpen) return
    if (value.trim()) setApplied(true)
    else close()
  }, [isOpen, value, close])

  // The field GROWS out of where it is and SHRINKS back into where it goes,
  // on BOTH sides at once (the owner, Dec 2026: "expand from present
  // position … to the left and right", "collapse from the right and left back
  // into button"). The layout changes at once; what moves is the field's
  // SKIN (`animateSkin`):
  //
  // - growing (the new box holds the old one): the real field's fill is
  //   drawn by a skin that opens from the old box to its own; idle, the old
  //   box is the search button, so both edges travel out of it, its icon and
  //   text carried along;
  // - shrinking: a GHOST of the field as it was (fixed, over the bar) closes
  //   its skin onto the new box while the real one waits under it, hidden —
  //   or, back to idle, onto the button, which shows through as it lands.
  //
  // Transforms and opacity only (it was a clip, which WebKit repaints per
  // frame): no width is animated, so nothing reflows per frame. The boxes
  // are read in a layout effect (after the commit, before paint) and in a
  // ResizeObserver.
  const wrapRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const lastBox = useRef<Box | null>(null)
  const modeRef = useRef(mode)
  const lastMode = useRef(mode)
  const lastValue = useRef(value)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const ghostKey = useRef(0)
  const besideRef = useRef<Beside[]>([])
  /** The skin of a grow still drawing (WebKit), to stop before the next. */
  const skinStop = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const el = wrapRef.current
    const prevMode = lastMode.current
    const prevValue = lastValue.current
    modeRef.current = mode
    lastMode.current = mode
    lastValue.current = value
    if (!el || prevMode === mode) return
    const from = lastBox.current
    const to = readBox(el)
    lastBox.current = to
    if (!from || prefersReducedMotion()) return
    el.getAnimations().forEach((a) => a.cancel())
    skinStop.current?.()
    skinStop.current = null
    if (prevMode === null) {
      fadeBesideOut(besideRef.current)
      besideRef.current = []
    }
    if (mode === null) fadeBesideIn(el)
    if (contains(to, from)) {
      // Grow: from the old box, out on both sides — its contents (the icon)
      // carried along by the left edge, the placeholder fading in once the
      // field is half open, as the Claude app's.
      const l = Math.max(0, from.left - to.left)
      const timing = { duration: SEARCH_RESIZE_MS, easing: SEARCH_EASE }
      skinStop.current = animateSkin(el, to, from, to, timing).stop
      if (l > 0) fieldRef.current?.animate([{ transform: `translateX(${l}px)` }, { transform: "none" }], timing)
      if (prevMode === null) {
        inputRef.current?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.25 }, { opacity: 1, offset: 0.55 }, { opacity: 1 }], {
          duration: SEARCH_RESIZE_MS,
        })
      }
    } else if (prevMode) {
      // Shrink: the field as it was closes onto where it now is. The ghost
      // spans both boxes (the button can sit a few px past the field's
      // applied edge) and its skin starts on the old one.
      const left = Math.min(from.left, to.left)
      const right = Math.max(from.left + from.width, to.left + to.width)
      setGhost({
        box: { left, top: from.top, width: right - left, height: from.height },
        from,
        to,
        toIdle: mode === null,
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
    const timing = { duration: SEARCH_RESIZE_MS, easing: SEARCH_EASE, fill: "forwards" as const }
    // Its contents (read before a skin goes in under them).
    const content = g.firstElementChild as HTMLElement | null
    // The ghost's shape is a skin moved by transforms (`animateSkin`).
    const skin = animateSkin(g, box, from, to, timing)
    const anim = skin.anim
    // Its contents ride the left edge in.
    const shift = to.left - from.left
    if (shift > 0) content?.animate([{ transform: "none" }, { transform: `translateX(${shift}px)` }], timing)
    // The text goes first — gone within a quarter of the shrink.
    g.querySelector<HTMLElement>("[data-ghost-text]")?.animate([{ opacity: 1 }, { opacity: 0, offset: 0.25 }, { opacity: 0 }], {
      duration: SEARCH_RESIZE_MS,
      fill: "forwards",
    })
    // Back into its button: the button is under it, in place, and shows
    // through as it lands.
    if (ghost.toIdle) {
      g.animate([{ opacity: 1 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: SEARCH_RESIZE_MS, fill: "forwards" })
    }
    const done = () => setGhost((cur) => (cur?.key === ghost.key ? null : cur))
    anim.addEventListener("finish", done)
    anim.addEventListener("cancel", done)
    return () => {
      anim.cancel()
      skin.stop()
    }
  }, [ghost])
  useEffect(() => () => skinStop.current?.(), [])

  return (
    <div
      ref={wrapRef}
      // `data-search-mode` is what the header grid lays itself out by; idle
      // the search is one of the joined action buttons (`data-hc`).
      data-search-mode={mode ?? undefined}
      data-hc={mode ? undefined : ""}
      data-search=""
      className="header-control min-w-0"
      style={{
        // Open, it takes the room the grid gives the actions' cell; idle it
        // is exactly as wide as it is tall, like its neighbours.
        flex: mode ? "1 1 0%" : "none",
        width: mode ? undefined : 44,
        // Under the ghost while it closes onto this box — but not the button
        // it closes into: that shows through as the ghost lands.
        opacity: ghost && !ghost.toIdle ? 0 : undefined,
      }}
    >
      <div
        className="relative flex h-11 w-full min-w-0 items-center"
        onPointerDown={mode ? onFieldPress : undefined}
        onMouseDown={mode ? onFieldPress : undefined}
        onClick={mode ? onFieldClick : undefined}
      >
        {mode === null ? (
          <button
            type="button"
            onClick={() => {
              besideRef.current = besideOf(wrapRef.current)
              onToggle()
            }}
            aria-label="Search"
            aria-expanded={false}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <Search className="h-5 w-5" />
          </button>
        ) : (
          <div ref={fieldRef} className="flex w-full min-w-0 items-center gap-2 pl-3.5 pr-3">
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
            {value.trim() && count && (
              <span className="flex-shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {count.n} {count.n === 1 ? count.one : count.many}
              </span>
            )}
            {value && (
              <button
                type="button"
                // The field's press handler keeps the focus where it is;
                // the click clears and stays open.
                onClick={clear}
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
            className="header-control pointer-events-none"
            // Inline: `.header-control` is unlayered CSS and sets `position:
            // relative`, which beats a `fixed` utility — the ghost sat at the
            // foot of the page, and the close showed no field at all.
            style={{ position: "fixed", zIndex: 100, left: ghost.box.left, top: ghost.box.top, width: ghost.box.width, height: ghost.box.height }}
          >
            {ghost.from.width > 60 ? (
              <div
                className="flex min-w-0 items-center gap-2 pl-3.5 pr-3"
                style={{ marginLeft: ghost.from.left - ghost.box.left, width: ghost.from.width }}
              >
                <Search className="h-[18px] w-[18px] flex-shrink-0 text-muted-foreground" />
                <span data-ghost-text className={ghost.value ? "min-w-0 flex-1 truncate text-base" : "min-w-0 flex-1 truncate text-base text-muted-foreground"}>
                  {ghost.value || placeholder}
                </span>
                {ghost.value && <X data-ghost-text className="h-4 w-4 flex-shrink-0 text-muted-foreground" />}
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
