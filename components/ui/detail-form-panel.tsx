"use client"

/**
 * A form that lives in the DETAIL panel — the right-hand pane beside a list on
 * a tablet, the full-screen overlay (with its back button and history entry)
 * on a phone. It is what the crew, aircraft and logbook forms already are; the
 * currency and duty forms used to be full-screen sheets of their own instead,
 * so selecting a currency covered the very list it was chosen from.
 *
 * The panel owns the scroller (chrome spacers, the inset scroll indicator) and
 * puts its Cancel / Save in the DETAIL header, where every other detail form
 * keeps them. Why Save is unavailable is said at the top of the form, the same
 * line the sheets carried beside their buttons.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { ScrollIndicator } from "@/components/ui/scroll-indicator"
import { HeaderTextButton } from "@/components/ui/header-controls"
import { useRegisterDetailActions } from "@/hooks/use-page-actions"
import { useCollapsingTitle } from "@/hooks/use-collapsing-title"
import { showActionToast, showToast } from "@/lib/utils/undo-toast"
import { holdUnsaved } from "@/lib/utils/unsaved"
import { useFlatGround } from "@/lib/layout/flat-ground"
import { DETAIL_TITLE_KEY } from "@/lib/layout/header-title"

export function DetailFormPanel({
  title,
  dirty,
  canSave,
  saving,
  status,
  error,
  onSave,
  onCancel,
  saveLabel = "Save",
  description,
  unsaved,
  onKeep,
  children,
}: {
  /** What the pane is — "New Currency", "Medical". */
  title: string
  /** One line under the title saying what the pane is for. */
  description?: string
  /** Something to save or throw away. A clean form shows no buttons at all. */
  dirty: boolean
  canSave: boolean
  saving: boolean
  /** Why Save is unavailable, in words. */
  status?: string | null
  error?: string | null
  onSave: () => void
  onCancel: () => void
  /** The commit's verb, where "Save" is not it ("Resolve"). */
  saveLabel?: string
  /**
   * What would be lost ("Medical"), while something has been CHANGED here. A
   * flight saves itself as it is typed, so a pilot leaves a form by its Back:
   * a new expiry date went with it, and nothing said so. Left unsaved, however
   * it was left, it says so and offers to keep it.
   */
  unsaved?: string | null
  /** Writes it after the form has gone: the record alone, nothing opened or selected. */
  onKeep?: () => Promise<unknown>
  children: ReactNode
}) {
  useFlatGround("detail")
  // The header's buttons are memoised; they call the latest handlers by ref,
  // kept current after each commit (not during render).
  const saveRef = useRef(onSave)
  const cancelRef = useRef(onCancel)
  const leftRef = useRef<{ what: string; keep?: () => Promise<unknown>; send: boolean } | null>(null)
  const settledRef = useRef(false)
  useLayoutEffect(() => {
    saveRef.current = onSave
    cancelRef.current = onCancel
    leftRef.current = unsaved ? { what: unsaved, keep: canSave ? onKeep : undefined, send: saveLabel === "Send" } : null
    // Saved or cancelled is settled, until it failed or there is something new.
    if (!dirty || error) settledRef.current = false
  })
  useEffect(
    () => () => {
      const left = leftRef.current
      if (!left || settledRef.current) return
      const said = `${left.what} not ${left.send ? "sent" : "saved"}`
      if (left.keep) showActionToast(said, left.send ? "Send" : "Save", left.keep, left.send ? "Couldn’t send it" : "Couldn’t save it")
      else showToast(said)
    },
    [],
  )
  // And a reload asked for over the form (the update banner) asks first.
  useEffect(() => (unsaved ? holdUnsaved(unsaved) : undefined), [unsaved])

  const actions = useMemo(
    () =>
      dirty ? (
        <>
          <HeaderTextButton onClick={() => ((settledRef.current = true), cancelRef.current())}>Cancel</HeaderTextButton>
          <HeaderTextButton primary disabled={!canSave || saving} onClick={() => ((settledRef.current = true), saveRef.current())}>
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : saveLabel}
          </HeaderTextButton>
        </>
      ) : null,
    [dirty, canSave, saving, saveLabel]
  )
  useRegisterDetailActions(actions, true)

  // Scrolled under the header, the title rides on it (small, between Back
  // and the commits) — see lib/layout/header-title.ts.
  const { titleRef, spacerRef, onScroll } = useCollapsingTitle(DETAIL_TITLE_KEY, title)
  // A form with no description that has once said why Save is unavailable keeps
  // that line's room, or every field moves up under the first letter typed.
  const [heldLine, setHeldLine] = useState(false)
  if (!heldLine && dirty && (status || error)) setHeldLine(true)

  return (
    <div className="relative flex h-full flex-col">
      <div data-elastic className="page-flat chrome-ground flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-hide" onScroll={onScroll}>
        <ScrollIndicator />
        {/* The title on the header band's colour, the form a rounded sheet
            under it. A form that overflows is given room for its title to
            reach the bar (`data-title-room`, header-title.tsx); one that
            fits does not scroll. */}
        <div data-title-room className="flex min-h-full flex-col">
        <div ref={spacerRef} className="h-chrome-top" />
        <div className="px-panel pb-3 pt-[3px]">
          <h2 ref={titleRef} data-large-title className="truncate px-1 text-xl font-semibold leading-[1.2]">
            {title}
          </h2>
          {/* ONE line under the title: an error, else why Save is not
              available, else the description. A status that came and went
              as its own line moved the whole form while the pilot typed
              (the owner's report on New Report: "Give it a title" vanished
              with the first letter and the fields jumped up). In the
              description's place it swaps text instead. */}
          {error ? (
            <p className="mt-1 px-1 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : dirty && status ? (
            <p className="mt-1 px-1 text-sm text-muted-foreground" role="status">
              {status}
            </p>
          ) : (
            (description || heldLine) && <p className="mt-1 min-h-5 px-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        <div className="page-sheet space-y-6 px-panel pt-3">
          {children}
          <div className="h-chrome-bottom" />
        </div>
        </div>
      </div>
    </div>
  )
}

const noop = () => {}

/**
 * A pane that only READS (or saves each change as it is made, as Settings
 * does): the same title, scroller and chrome spacers as a form, and no header
 * buttons. Six callers each passed `dirty={false}` and four no-op handlers.
 */
export function ReadingPanel({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <DetailFormPanel
      title={title}
      description={description}
      dirty={false}
      canSave={false}
      saving={false}
      onSave={noop}
      onCancel={noop}
    >
      {children}
    </DetailFormPanel>
  )
}
