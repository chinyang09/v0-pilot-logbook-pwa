/**
 * Which way a route change moves (the owner, Dec 2026: page transitions like
 * the Claude app's on Android). Three kinds, drawn by `KeepAlivePages`:
 *
 * | kind | when | looks |
 * |---|---|---|
 * | `push` | a page reached FROM another (a Flight Deck card's section, the briefing from a flight, `/crew/new`) | in from 10% to the right, crossfading with the page it came from, which goes 10% left |
 * | `pop` | back to the page a push came from (Back, the system back, or a tab to it) | the reverse |
 * | `fade` | between top-level destinations (the tabs, the sidebar) | a ~60ms crossfade; between two TABS of the bar the sheet's content also slides in ~18px from the side of the tab chosen (`tabDirection`) |
 *
 * A back the BROWSER already animated (Android's predictive back gesture in
 * Chrome: `PopStateEvent.hasUAVisualTransition`) draws nothing of ours —
 * the page under the gesture is already on screen when the route changes, and
 * a second animation after the system's was the swipe and the button looking
 * different.
 *
 * Decided by, in order: what the caller SAID (`setNextPageTransition`, just
 * before navigating — `markDeckReturn` says push, `goBackToDeck` pop); a return
 * to the page the last push came from; then the depth of the two paths
 * (`/crew/new` is deeper than `/crew`); else a fade.
 */

export type PageTransitionKind = "push" | "pop" | "fade"

/** A stated kind is for the navigation that follows it, not one much later. */
const STATED_FOR_MS = 2000

let stated: { kind: PageTransitionKind; at: number } | null = null
/** The pushes still open, innermost last: going back to `from` from `to` is a pop. */
const pushes: { from: string; to: string }[] = []

export function setNextPageTransition(kind: PageTransitionKind): void {
  stated = { kind, at: Date.now() }
}

function depth(path: string): number {
  return Math.max(1, path.split("/").filter(Boolean).length)
}

/** The kind of the route change from `prev` to `next` (route keys, no query). */
export function decidePageTransition(prev: string, next: string): PageTransitionKind {
  const said = stated && Date.now() - stated.at < STATED_FOR_MS ? stated.kind : null
  stated = null
  let open = -1
  for (let i = pushes.length - 1; i >= 0; i--) {
    if (pushes[i].to === prev && pushes[i].from === next) {
      open = i
      break
    }
  }
  let kind: PageTransitionKind
  if (said) kind = said
  else if (open >= 0) kind = "pop"
  else if (depth(next) > depth(prev)) kind = "push"
  else if (depth(next) < depth(prev)) kind = "pop"
  else kind = "fade"
  if (kind === "push") {
    pushes.push({ from: prev, to: next })
    if (pushes.length > 20) pushes.shift()
  } else if (kind === "pop") {
    if (open >= 0) pushes.splice(open)
  } else {
    // A tab is a fresh start: nothing is "behind" it any more.
    pushes.length = 0
  }
  return kind
}

/** The page a push opened `path` from, while that push is still open — where its Back goes. */
export function pushedFrom(path: string): string | null {
  for (let i = pushes.length - 1; i >= 0; i--) if (pushes[i].to === path) return pushes[i].from
  return null
}

/**
 * Whether the page now mounting at `path` was reached FROM another: a push
 * just stated, or one still open. Read as it mounts, before the route change
 * is decided, so its header is right in its first frame.
 */
export function arrivedByPush(path: string): boolean {
  return pushedFrom(path) !== null || (stated?.kind === "push" && Date.now() - stated.at < STATED_FOR_MS)
}

/* ── Which way along the bar ─────────────────────────────────────────── */

/**
 * Between two tabs of the bar, which way the switch goes: 1 to a tab on the
 * RIGHT, -1 to one on the left, 0 when either end is not a tab (a sidebar
 * destination) or they are the same. The Claude app's tab switch (the owner's
 * recording, Dec 2026): the sheet's content comes in from the side of the tab
 * chosen. Pure, over the bar's hrefs in order.
 */
export function tabDirectionIn(order: readonly string[], prev: string, next: string): -1 | 0 | 1 {
  const a = order.indexOf(prev)
  const b = order.indexOf(next)
  if (a < 0 || b < 0 || a === b) return 0
  return b > a ? 1 : -1
}

/** `tabDirectionIn` over the bar on screen (`a[data-nav-tab]`, in DOM order —
 *  both bars, where both are mounted, carry the same tabs in the same order).
 *  Reads attributes only, never layout: it runs in a navigation's commit. */
export function tabDirection(prev: string, next: string): -1 | 0 | 1 {
  if (typeof document === "undefined") return 0
  const order: string[] = []
  for (const a of document.querySelectorAll<HTMLAnchorElement>("a[data-nav-tab]")) {
    const href = a.getAttribute("href")
    if (href && !order.includes(href)) order.push(href)
  }
  return tabDirectionIn(order, prev, next)
}

/* ── A back the browser animated itself ─────────────────────────────────── */

let uaTransitionAt = 0
if (typeof window !== "undefined") {
  // Capture, so it is noted before the router's own popstate listener runs
  // and renders the page it goes back to.
  window.addEventListener(
    "popstate",
    (e) => {
      uaTransitionAt = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition ? Date.now() : 0
    },
    true,
  )
}
const UA_TRANSITION_FOR_MS = 1000

/** Whether the route change now being drawn came from a back the browser
 *  animated itself (a predictive back gesture) — read without using it up. */
export function peekUAVisualTransition(): boolean {
  return uaTransitionAt > 0 && Date.now() - uaTransitionAt < UA_TRANSITION_FOR_MS
}

/** The same, used up: the route change has been drawn. */
export function consumeUAVisualTransition(): boolean {
  const ua = peekUAVisualTransition()
  uaTransitionAt = 0
  return ua
}

/* ── A transition running, for the header's flying title ───────────────── */

let running = false
const listeners = new Set<() => void>()

export function setPageTransitionRunning(next: boolean): void {
  if (next === running) return
  running = next
  listeners.forEach((l) => l())
}

export function isPageTransitionRunning(): boolean {
  return running
}

export function subscribePageTransition(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/* ── The page that is leaving, when it is not kept alive ────────────────── */

const SCROLLERS = "main, [class*='overflow-y-auto'], [class*='overflow-auto'], [class*='overflow-y-scroll']"

let snapshot: { el: HTMLElement; scrolls: [number, number][]; at: number } | null = null

/**
 * A copy of a page Next is about to unmount — taken while it is still in the
 * document (a layout-effect cleanup runs before its host node is removed) —
 * so it can slide out as the next page slides in. Its scroll offsets are
 * noted, because a copy starts at the top.
 */
export function snapshotLeavingPage(el: HTMLElement | null): void {
  if (!el?.isConnected) return
  const scrolls: [number, number][] = []
  el.querySelectorAll<HTMLElement>(SCROLLERS).forEach((n, i) => {
    if (n.scrollTop > 0) scrolls.push([i, n.scrollTop])
  })
  const copy = el.cloneNode(true) as HTMLElement
  // The header was drawing its title; the copy shows its own.
  copy.querySelectorAll<HTMLElement>("[data-large-title]").forEach((h) => (h.style.opacity = ""))
  snapshot = { el: copy, scrolls, at: Date.now() }
}

let headerSnapshot: { el: HTMLElement; at: number } | null = null

/**
 * A copy of the shell's HEADER as the route changes — taken in the same
 * commit as the page's (`HeaderSnapshot`, a layout-effect cleanup that runs
 * before the header's own children change), so on a phone it can leave WITH
 * the page it headed, as the Claude app's screens do.
 */
export function snapshotLeavingHeader(el: HTMLElement | null): void {
  if (!el?.isConnected) return
  const copy = el.cloneNode(true) as HTMLElement
  copy.removeAttribute("data-shell-header")
  // Still laid out as the header (its variables, globals.css) when it is
  // held beside it on a tab's crossfade.
  copy.setAttribute("data-header-copy", "")
  copy.setAttribute("aria-hidden", "true")
  copy.setAttribute("inert", "")
  copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"))
  headerSnapshot = { el: copy, at: Date.now() }
}

/** The leaving header's copy, once (null when there is none, or it is stale). */
export function takeLeavingHeader(): HTMLElement | null {
  const s = headerSnapshot
  headerSnapshot = null
  if (!s || Date.now() - s.at > 1000) return null
  return s.el
}

/** Forget the leaving page's copy (a change drawn without a transition). */
export function discardLeavingSnapshot(): void {
  snapshot = null
}

/** The snapshot of the page that just left, placed in `parent`, once. */
export function takeLeavingSnapshot(parent: HTMLElement): HTMLElement | null {
  const s = snapshot
  snapshot = null
  if (!s || Date.now() - s.at > 1000) return null
  parent.appendChild(s.el)
  const nodes = s.el.querySelectorAll<HTMLElement>(SCROLLERS)
  for (const [i, top] of s.scrolls) {
    const n = nodes[i]
    if (n) n.scrollTop = top
  }
  return s.el
}
