"use client"

import { useCallback, useEffect, useRef } from "react"

import {
  createMarkerId,
  dropMarker,
  isTopMarker,
  pushMarker,
} from "@/lib/utils/history-markers"

/**
 * Make the SYSTEM BACK gesture close an overlay instead of leaving the app.
 *
 * On Android the edge-swipe is a history `back()`, and an overlay that only
 * listens for Escape is invisible to it: the router navigates to the previous
 * page and the overlay — portalled to `document.body`, so nothing unmounts it —
 * is left floating over a screen it has nothing to do with. That is what
 * happened to the flight card's context preview.
 *
 * The fix is a MARKER history entry, pushed at the same URL when the overlay
 * opens. It changes nothing about the route (Next's router integrates with
 * `pushState`, and the URL is the one already showing) — it exists only to give
 * the back gesture something of ours to consume.
 *
 * ── Every dismissal goes through `back()`, and that is the load-bearing part ──
 *
 * The obvious shape — "close the overlay, then pop our entry on the way out" —
 * has a race that bites exactly where it hurts most. Several of these overlays
 * dismiss by DOING something, and the something is usually a navigation: the
 * preview's Next Leg creates a flight and opens it, which is a `router.push`.
 * Pop-on-unmount would issue that push while our own `back()` was still queued,
 * and the back would then undo it — the user taps Next Leg and lands on the
 * logbook with the new flight closed.
 *
 * So `dismiss()` does not close anything directly. It calls `history.back()`,
 * and the `popstate` that follows is the single place the overlay closes and
 * any follow-up action runs. By then the entry is provably gone, so a
 * `router.push` from that action is building on a clean stack. The back gesture
 * lands in the same handler, so the two paths cannot drift.
 *
 * @param active   Whether the overlay is up. Pushing happens on the false→true
 *                 edge; the entry is released when it goes false or unmounts.
 * @param onDismiss Runs once the marker has been consumed. Start the close
 *                 animation here — it does NOT need to unmount synchronously.
 * @returns `dismiss(after?)` — call it from every other close path (scrim tap,
 *          Escape, an action button). `after` runs immediately after
 *          `onDismiss`, with the history entry already released.
 */
export function useBackDismiss(active: boolean, onDismiss: () => void) {
  // Written in an effect, not during render — the ref is only ever read from a
  // popstate handler or an event, both of which run after the commit.
  const onDismissRef = useRef(onDismiss)
  useEffect(() => {
    onDismissRef.current = onDismiss
  })

  /** True while OUR marker entry is on the stack and not yet consumed. */
  const ownsEntryRef = useRef(false)
  /** Queued by `dismiss(after)`, run by the popstate handler. */
  const afterRef = useRef<(() => void) | null>(null)
  /**
   * Set the moment a dismissal starts, cleared never — the overlay is going.
   *
   * `history.back()` does not take effect synchronously; the `popstate` that
   * releases the entry arrives in a later task. So a caller that fires in
   * BURSTS would call `back()` several times before the first one landed and
   * walk the user back through unrelated history — and one does: the cascade
   * dismisses on `scroll`/`wheel`/`touchmove`.
   */
  const dismissingRef = useRef(false)
  /**
   * `dismiss()` has called `history.back()` for our entry and it has not
   * landed yet.
   *
   * A parent can unmount the overlay in the SAME tap that dismisses it — the
   * time picker's Save calls `onSelect`, whose handler closes the picker
   * itself, and then `dismiss()`. The cleanup below runs before that `back()`
   * arrives, still believes it owns the entry, and used to issue a SECOND
   * `back()` for it: the first popped the marker, the second popped the page
   * underneath — saving a time in a phone's flight overlay closed the flight.
   */
  const backIssuedRef = useRef(false)
  /**
   * The URL the marker was pushed at.
   *
   * `back()` only takes the marker back while the marker is the TOP of the
   * stack. If something navigated in the meantime — the sidebar's
   * close-on-`pathname` effect is exactly this shape: a route change closes it,
   * which tears this down — the marker is buried one entry below the new page,
   * and `back()` would undo the navigation instead of releasing anything. So a
   * release only fires while we are still where we pushed. A buried marker is
   * left alone; it is a duplicate entry for a page the user was already on, so
   * passing back through it looks like nothing happened rather than like the
   * app refusing to navigate.
   */
  const hrefRef = useRef("")
  /**
   * A release scheduled by cleanup but not yet issued.
   *
   * The cleanup pops our marker, and `history.back()` only takes effect in a
   * later task — so a teardown IMMEDIATELY followed by a re-run (React
   * StrictMode double-invokes every effect in development, and any fast
   * `active` toggle does the same) issued the `back()` after the new effect had
   * already pushed a fresh marker and attached its listener. The overlay then
   * dismissed itself, on its own, a few hundred milliseconds after opening.
   * Measured in dev: the context preview closed before the user touched it.
   *
   * Deferring the release by a task and cancelling it if the effect comes
   * straight back means a remount keeps the marker it already had, and a real
   * teardown still gives it up on the next tick.
   */
  const pendingReleaseRef = useRef<number | undefined>(undefined)
  /**
   * This instance's claim on the shared marker stack.
   *
   * The href guard above catches a marker buried by a NAVIGATION. It cannot see
   * a marker buried by ANOTHER OVERLAY, which is what happens when two dialogs
   * hand off in one commit: the outgoing one's deferred release fires after the
   * incoming one has pushed, so `back()` takes the new dialog's entry and the
   * new dialog dismisses itself. See `lib/utils/history-markers.ts`.
   */
  const markerIdRef = useRef(createMarkerId())
  /** `history.length` once our marker was pushed or reclaimed — see `showingOwnEntry`. */
  const lengthRef = useRef(0)

  useEffect(() => {
    if (!active) return
    const markerId = markerIdRef.current

    // Came straight back — keep the entry we were about to give up.
    if (pendingReleaseRef.current !== undefined) {
      window.clearTimeout(pendingReleaseRef.current)
      pendingReleaseRef.current = undefined
      ownsEntryRef.current = true
      hrefRef.current = window.location.href
    }

    // Shown again ON our own marker — the back gesture returned to the entry
    // this instance pushed before it was set aside (the Flight Deck's card,
    // left for another page and come back to). Reclaim it: pushing a second
    // entry carrying the same id meant the first `back()` landed on the
    // other one, which `onPop` reads as "still ours", and Collapse did nothing.
    if (!ownsEntryRef.current && window.history.state?.__overlayId === markerId) {
      ownsEntryRef.current = true
      hrefRef.current = window.location.href
      lengthRef.current = window.history.length
    }

    const alreadyOwned = ownsEntryRef.current

    // Reset on the OPEN edge, not on close. A dialog wrapper stays mounted
    // across open/close cycles — its `active` merely goes false — so a
    // dismissal flag left set would make the SECOND open undismissable.
    dismissingRef.current = false
    backIssuedRef.current = false
    afterRef.current = null

    // Same URL, so there is nothing to navigate to — `history.state` carries a
    // flag purely so this entry is identifiable in a debugger. Skipped when we
    // just reclaimed a pending release, or the stack grows an entry per remount.
    if (!alreadyOwned) {
      window.history.pushState(
        { ...window.history.state, __overlay: true, __overlayId: markerId },
        "",
        window.location.href,
      )
      ownsEntryRef.current = true
      hrefRef.current = window.location.href
      lengthRef.current = window.history.length
    }
    pushMarker(markerId)

    const onPop = () => {
      // Every listener hears every popstate. If the entry now current is
      // still OURS, the pop took an overlay opened ON TOP of this one — the
      // date picker over a form sheet — and this one stays. Without the check
      // saving a date closed the form underneath it as well.
      if (window.history.state?.__overlayId === markerId) return
      // Our entry is gone — either the user swiped back or `dismiss()` popped
      // it. Both mean the same thing from here.
      ownsEntryRef.current = false
      backIssuedRef.current = false
      dropMarker(markerId)
      const after = afterRef.current
      afterRef.current = null
      onDismissRef.current()
      after?.()
    }
    window.addEventListener("popstate", onPop)

    return () => {
      window.removeEventListener("popstate", onPop)
      // Torn down without going through `dismiss` (a parent dropped the
      // overlay outright). Take the marker back so it can't swallow the user's
      // next back press — but only while it is still the top of the stack, or
      // the `back()` undoes whatever navigated. See hrefRef.
      if (ownsEntryRef.current) {
        ownsEntryRef.current = false
        if (backIssuedRef.current) {
          // `dismiss()` already sent the one `back()` this entry needs; it
          // lands after we are gone. See backIssuedRef.
          dropMarker(markerId)
        } else if (window.location.href === hrefRef.current) {
          // Deferred and cancellable — see pendingReleaseRef.
          pendingReleaseRef.current = window.setTimeout(() => {
            pendingReleaseRef.current = undefined
            // Re-checked HERE, not when the release was scheduled: the whole
            // point of the deferral is that other things happen in between,
            // and one of them is another overlay pushing its own marker on
            // top of ours. Popping then would dismiss THAT overlay.
            if (dropMarker(markerId)) window.history.back()
          }, 0)
        } else {
          dropMarker(markerId)
        }
      }
    }
  }, [active])

  return useCallback((after?: () => void) => {
    if (dismissingRef.current) return
    dismissingRef.current = true
    const markerId = markerIdRef.current
    if (
      ownsEntryRef.current &&
      window.location.href === hrefRef.current &&
      // The entry SHOWING is ours. The URL alone cannot tell: left for
      // another page and come back to by a tab (a NEW entry at the same URL),
      // `back()` went to the other page (the owner's report, Dec 2026: a
      // Flight Deck card collapsed back onto the page visited before).
      showingOwnEntry(markerId, lengthRef.current) &&
      isTopMarker(markerId)
    ) {
      // Do NOT close here. `onPop` is the one place that closes, so the entry
      // is always released before anything downstream navigates.
      afterRef.current = after ?? null
      backIssuedRef.current = true
      window.history.back()
      return
    }
    // No marker of ours on top — either it was never pushed, something
    // navigated past it, or another overlay pushed on top. Close directly;
    // popping here would take the wrong entry.
    ownsEntryRef.current = false
    dropMarker(markerId)
    onDismissRef.current()
    after?.()
  }, [])
}

/**
 * Is the history entry SHOWING the marker this instance pushed? Its state
 * carries our id when it is. A state without it is ours only while the stack
 * has not grown since — something may have replaced the entry's state at the
 * same URL (`use-detail-panel`'s re-sync), but a page visited and come back to
 * by a tab is two entries more at the same URL, and a `back()` there goes to
 * the page visited.
 */
function showingOwnEntry(markerId: number, lengthAtPush: number): boolean {
  const id = window.history.state?.__overlayId
  if (id === markerId) return true
  if (id !== undefined) return false
  return window.history.length === lengthAtPush
}
