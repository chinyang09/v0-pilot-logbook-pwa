"use client"

/**
 * Feedback — a bug, a new feature or a tweak, written on the go.
 *
 * Main / detail like every other page: the list of what has been sent (and
 * what is still waiting to send) on the left, a report in the detail panel.
 * The + opens a new one there. A report remembers the page the pilot was on
 * before they came here, the build and the device, so it can be reproduced
 * without asking; written offline it waits in an outbox (`lib/feedback/client`)
 * and goes once the app is online. Reports land in MongoDB (`feedback`), where
 * they are read and worked through.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Bug, ChevronDown, Lightbulb, MessageSquarePlus, Plus, SlidersHorizontal, CloudOff, Trash2 } from "lucide-react"
import { SwipeableCard } from "@/components/swipeable-card"
import { PageContainer } from "@/components/page-container"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { FormSection } from "@/components/ui/form-section"
import { DetailFormPanel, ReadingPanel } from "@/components/ui/detail-form-panel"
import { ReadOnlyRow, SelectRow, SettingsRow } from "@/components/ui/settings-row"
import { PanelLoading } from "@/components/ui/page-loading"
import { useAuth } from "@/components/providers/auth-provider"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { NOTHING_TO_SELECT, showDetailPanel, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { showToast, showUndoToast } from "@/lib/utils/undo-toast"
import { useStamp } from "@/hooks/use-stamp"
import { cn } from "@/lib/utils"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import {
  actOnFeedback,
  captureContext,
  fetchFeedback,
  flushOutbox,
  newFeedbackId,
  readOutbox,
  submitFeedback,
  subscribeOutbox,
} from "@/lib/feedback/client"
import {
  FEEDBACK_AREAS,
  FEEDBACK_KIND_LABEL,
  FEEDBACK_KINDS,
  FEEDBACK_LIMITS,
  FEEDBACK_STATUS_LABEL,
  FEEDBACK_STATUS_MEANING,
  feedbackProblem,
  hasUnansweredReply,
  isClosedStatus,
  type FeedbackArea,
  type FeedbackDraft,
  type FeedbackItem,
  type FeedbackKind,
} from "@/lib/feedback/types"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

const NEW_SENTINEL = "__new__"

const KIND_ICON: Record<FeedbackKind, typeof Bug> = {
  bug: Bug,
  feature: Lightbulb,
  tweak: SlidersHorizontal,
}

/** The area a route is most likely about. */
function areaOf(route: string): FeedbackArea {
  const first = route.split("/")[1] ?? ""
  const byPath: Record<string, FeedbackArea> = {
    "": "Flight Deck",
    summary: "Summary",
    notes: "Notes",
    logbook: "Logbook",
    flights: "Flight Form",
    import: "Import",
    briefing: "Briefing",
    roster: "Calendar",
    aircraft: "Aircraft",
    airports: "Airports",
    crew: "Crew",
    currencies: "Currencies",
    fdp: "FDP",
    discrepancies: "Discrepancies",
    settings: "Settings",
    account: "Account",
  }
  return byPath[first] ?? "Other"
}

// The outbox, read as a store so the list follows a send from anywhere.
const NO_DRAFTS: FeedbackDraft[] = []
let outboxCache: { userId: string; raw: string; items: FeedbackDraft[] } | null = null
function outboxSnapshot(userId: string | null): FeedbackDraft[] {
  if (!userId) return NO_DRAFTS
  const items = readOutbox(userId)
  const raw = JSON.stringify(items.map((d) => d.id))
  if (outboxCache?.userId === userId && outboxCache.raw === raw) return outboxCache.items
  outboxCache = { userId, raw, items: items.length ? items : NO_DRAFTS }
  return outboxCache.items
}

export default function FeedbackPage() {
  const userId = useAuth().user?.userId ?? null
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()

  const [items, setItems] = useState<FeedbackItem[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const waiting = useSyncExternalStore(
    subscribeOutbox,
    () => outboxSnapshot(userId),
    () => NO_DRAFTS,
  )

  const load = useCallback(async () => {
    try {
      const next = await fetchFeedback()
      setItems(next)
      setLoadError(null)
    } catch {
      setLoadError(navigator.onLine ? "Couldn't load your reports. Try again later." : "Offline — your reports show once you are online.")
      setItems((prev) => prev ?? [])
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (userId && navigator.onLine) await flushOutbox(userId)
      if (!cancelled) await load()
    })()
    return () => {
      cancelled = true
    }
  }, [userId, load])

  // Back online, the list comes back by itself — the outbox host sends what
  // was waiting, and this reads what the server now holds.
  useEffect(() => {
    const onOnline = () => void load()
    window.addEventListener("online", onOnline)
    return () => window.removeEventListener("online", onOnline)
  }, [load])

  // A follow-up or a status change answers with the report as it now stands.
  const replaceItem = useCallback((next: FeedbackItem) => {
    setItems((prev) => (prev ? prev.map((i) => (i.id === next.id ? next : i)) : prev))
  }, [])

  const selected = useMemo(
    () => items?.find((i) => i.id === selectedId) ?? waiting.find((d) => d.id === selectedId) ?? null,
    [items, waiting, selectedId],
  )

  const creatingRef = useRef<false | { sel: string | null }>(false)
  // The panel is built before `remove` (below) is defined; it reaches it through this.
  const removeRef = useRef<(item: FeedbackItem) => void>(() => {})

  const syncDetailPanel = useCallback(() => {
    if (creatingRef.current) {
      if (selectedId === NEW_SENTINEL || selectedId === creatingRef.current.sel) return
      creatingRef.current = false
    }
    if (items === null) {
      setDetailContent(<PanelLoading />)
      return
    }
    setDetailContent(
      selected ? <FeedbackDetail key={selected.id} report={selected} onUpdated={replaceItem} onRemove={(i) => removeRef.current(i)} /> : items.length || waiting.length ? null : NOTHING_TO_SELECT,
    )
  }, [selectedId, selected, items, waiting.length, setDetailContent, replaceItem])

  useEffect(() => {
    syncDetailPanel()
  }, [syncDetailPanel])

  const openNew = useCallback(() => {
    if (!userId) return
    creatingRef.current = { sel: selectedId }
    const close = () => {
      creatingRef.current = false
      if (isDesktop) syncDetailPanel()
      else setSelectedId(null)
    }
    setDetailContent(
      <NewFeedbackPanel
        key={`new-${Date.now()}`}
        userId={userId}
        onCancel={close}
        onSent={async (id, outcome) => {
          creatingRef.current = false
          if (outcome === "sent") await load()
          // A phone goes back to the list, where the report now leads; a
          // tablet shows it beside the list. A dialog to acknowledge here put
          // its own history entry over the overlay's, and Back then landed on
          // an empty "Select …" pane before it reached the list.
          if (isDesktop) setSelectedId(id)
          else setSelectedId(null)
          showToast(outcome === "sent" ? "Report sent" : "Saved · sends once you're online")
        }}
      />,
    )
    if (isDesktop) showDetailPanel()
    else setSelectedId(NEW_SENTINEL)
  }, [userId, selectedId, isDesktop, setDetailContent, setSelectedId, syncDetailPanel, load])

  const actions = useMemo(
    () => (
      <HeaderIconButton ariaLabel="New report" onClick={openNew}>
        <Plus className="h-5 w-5" />
      </HeaderIconButton>
    ),
    [openNew],
  )
  useRegisterMainActions(actions, true)

  const open = useCallback((id: string) => setSelectedId(id), [setSelectedId])
  // What happened last leads: a reply or a reopened report comes to the top.
  const sent = useMemo(() => [...(items ?? [])].sort((a, b) => b.updatedAt - a.updatedAt), [items])
  // Done and Won't Do fold away under one row: the list is what is still
  // being worked on (the owner: done reports "stay indefinitely" and bloat it).
  const active = useMemo(() => sent.filter((i) => !isClosedStatus(i.status)), [sent])
  const closed = useMemo(() => sent.filter((i) => isClosedStatus(i.status)), [sent])
  const [showClosed, setShowClosed] = useState(false)

  // Removing takes a report off the pilot's list (the server keeps it for
  // whoever works through it), with an Undo — the app's one-tap delete.
  const remove = useCallback(
    (report: FeedbackItem) => {
      setItems((prev) => (prev ? prev.filter((i) => i.id !== report.id) : prev))
      if (selectedId === report.id) setSelectedId(null)
      actOnFeedback(report.id, { action: "remove" })
        .then(() =>
          showUndoToast(`"${report.title}" removed`, async () => {
            await actOnFeedback(report.id, { action: "restore" })
            await load()
          }),
        )
        .catch((e: Error) => {
          setItems((prev) => (prev && !prev.some((i) => i.id === report.id) ? [...prev, report] : prev))
          showToast(e.message)
        })
    },
    [load, selectedId, setSelectedId],
  )
  useEffect(() => {
    removeRef.current = remove
  }, [remove])

  return (
    <PageContainer flat title="Feedback">
      <div className="px-panel pt-3 space-y-6">
        {items === null && <Skeleton className="h-40 w-full rounded-xl" />}

        {loadError && (sent.length > 0 || waiting.length > 0) && (
          <p className="px-1 text-sm text-muted-foreground">{loadError}</p>
        )}

        {loadError && sent.length === 0 && waiting.length === 0 && (
          <EmptyState
            icon={CloudOff}
            title="Reports Unavailable"
            description={loadError}
            action={
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Try Again
              </Button>
            }
          />
        )}

        {items !== null && sent.length === 0 && waiting.length === 0 && !loadError && (
          <EmptyState
            icon={MessageSquarePlus}
            title="Nothing Reported Yet"
            action={
              <Button variant="outline" size="sm" onClick={openNew}>
                <Plus className="h-4 w-4" />
                New Report
              </Button>
            }
          />
        )}

        {waiting.length > 0 && (
          <FormSection title={`Waiting to Send · ${waiting.length}`}>
            {waiting.map((d) => (
              <FeedbackRow key={d.id} report={d} waiting selected={isDesktop && d.id === selectedId} onOpen={open} />
            ))}
          </FormSection>
        )}

        {active.length > 0 && (
          <FormSection title={`Open · ${active.length}`}>
            {active.map((d) => (
              <FeedbackRow key={d.id} report={d} selected={isDesktop && d.id === selectedId} onOpen={open} onRemove={remove} />
            ))}
          </FormSection>
        )}

        {closed.length > 0 && (
          <FormSection>
            <button
              type="button"
              aria-expanded={showClosed}
              onClick={() => setShowClosed((v) => !v)}
              className="row-divider relative flex w-full items-center gap-3 px-4 py-3 text-left"
            >
              <span className="flex-1 text-[15px] text-foreground">Done</span>
              <span className="text-sm tabular-nums text-muted-foreground">{closed.length}</span>
              <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", showClosed && "rotate-180")} aria-hidden />
            </button>
            {showClosed &&
              closed.map((d) => (
                <FeedbackRow key={d.id} report={d} selected={isDesktop && d.id === selectedId} onOpen={open} onRemove={remove} />
              ))}
          </FormSection>
        )}
      </div>
    </PageContainer>
  )
}

const FeedbackRow = memo(function FeedbackRow({
  report,
  waiting = false,
  selected,
  onOpen,
  onRemove,
}: {
  report: FeedbackDraft | FeedbackItem
  waiting?: boolean
  selected: boolean
  onOpen: (id: string) => void
  /** A sent report swipes away (`remove`); one still waiting to send does not. */
  onRemove?: (report: FeedbackItem) => void
}) {
  const stamp = useStamp()
  const Icon = KIND_ICON[report.kind] ?? Bug
  const replied = "messages" in report && hasUnansweredReply(report)
  // The section already says Open or Done; the row says only what it does not.
  const status =
    "status" in report
      ? replied
        ? "Replied"
        : report.status === "open" || report.status === "done"
          ? ""
          : FEEDBACK_STATUS_LABEL[report.status]
      : "Not sent yet"
  const swipes = !!onRemove && "status" in report
  const row = (
    <button
      type="button"
      onClick={() => onOpen(report.id)}
      className={cn(
        // In a swipe row the divider is the row's (`separated`).
        !swipes && "row-divider",
        "relative flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
        selected && SELECTED_ROW,
      )}
    >
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium leading-snug text-foreground">{report.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {FEEDBACK_KIND_LABEL[report.kind]} · {report.area} · {stamp(report.writtenAt)}
        </span>
      </span>
      <span
        className={cn(
          "shrink-0 text-xs",
          waiting ? "inline-flex items-center gap-1 text-status-warning" : replied ? "font-medium text-primary" : "text-muted-foreground",
        )}
      >
        {waiting && <CloudOff className="h-3.5 w-3.5" aria-hidden />}
        {status}
      </span>
    </button>
  )
  if (!swipes) return row
  return (
    <SwipeableCard
      id={`feedback-${report.id}`}
      variant="row"
      separated
      actions={[
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: "Remove from the list",
          variant: "destructive",
          onClick: () => onRemove(report),
        },
      ]}
    >
      {row}
    </SwipeableCard>
  )
})

function FeedbackDetail({
  report,
  onUpdated,
  onRemove,
}: {
  report: FeedbackDraft | FeedbackItem
  onUpdated: (item: FeedbackItem) => void
  onRemove: (item: FeedbackItem) => void
}) {
  const sentItem = "status" in report ? report : null
  const stamp = useStamp()
  const [followUp, setFollowUp] = useState("")
  const [busy, setBusy] = useState<null | "message" | "complete" | "reopen">(null)
  const [error, setError] = useState<string | null>(null)

  const act = async (kind: "message" | "complete" | "reopen") => {
    if (!sentItem || busy) return
    setBusy(kind)
    setError(null)
    try {
      const item = await actOnFeedback(
        sentItem.id,
        kind === "message" ? { action: "message", messageId: newFeedbackId(), text: followUp.trim() } : { action: kind },
      )
      if (kind === "message") setFollowUp("")
      onUpdated(item)
      showToast(kind === "message" ? "Follow-up sent" : kind === "complete" ? "Marked done" : "Reopened")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <ReadingPanel title={report.title} description={`${FEEDBACK_KIND_LABEL[report.kind]} · ${report.area}`}>
      <FormSection title="Status">
        <ReadOnlyRow label="Status" value={sentItem ? FEEDBACK_STATUS_LABEL[sentItem.status] : "Waiting to send"} />
        <p className="row-divider relative px-4 py-3 text-sm text-muted-foreground">
          {sentItem
            ? FEEDBACK_STATUS_MEANING[sentItem.status]
            : "Sends once you're online."}
        </p>
        <ReadOnlyRow label="Written" value={stamp(report.writtenAt)} />
        {sentItem && sentItem.updatedAt > sentItem.createdAt + 60_000 && (
          <ReadOnlyRow label="Last Activity" value={stamp(sentItem.updatedAt)} />
        )}
      </FormSection>

      {report.details && (
        <FormSection title="Details">
          <p className="whitespace-pre-wrap break-words px-4 py-3.5 text-[15px] text-foreground">{report.details}</p>
        </FormSection>
      )}

      {sentItem && sentItem.messages.length > 0 && (
        <FormSection title="Conversation">
          {sentItem.messages.map((m) =>
            m.event ? (
              <p key={m.id} className="row-divider relative px-4 py-2.5 text-xs text-muted-foreground">
                {m.from === "pilot" ? "You" : "Updated"}: {m.text} · {stamp(m.at)}
              </p>
            ) : (
              <div key={m.id} className="row-divider relative px-4 py-3">
                <p className={cn("text-xs font-medium", m.from === "team" ? "text-primary" : "text-muted-foreground")}>
                  {m.from === "team" ? "Reply" : "You"} · {stamp(m.at)}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-[15px] text-foreground">{m.text}</p>
              </div>
            ),
          )}
        </FormSection>
      )}

      {sentItem && (
        <>
          <FormSection title="Follow-Up">
            <DetailsField
              value={followUp}
              onChange={setFollowUp}
              label="Follow-up"
              placeholder={
                isClosedStatus(sentItem.status)
                  ? "Reopens it"
                  : "Add"
              }
              rows={3}
            />
          </FormSection>
          {error && (
            <p role="alert" className="px-1 text-sm text-destructive">
              {error}
            </p>
          )}
          <ActionStack>
            <ActionRow
              label={busy === "message" ? "Sending…" : "Send Follow-Up"}
              primary
              disabled={!followUp.trim() || busy !== null}
              onClick={() => void act("message")}
            />
            {isClosedStatus(sentItem.status) ? (
              <ActionRow
                label={busy === "reopen" ? "Reopening…" : "Reopen"}
                disabled={busy !== null}
                onClick={() => void act("reopen")}
              />
            ) : (
              <ActionRow
                label={busy === "complete" ? "Saving…" : "Mark Done"}
                disabled={busy !== null}
                onClick={() => void act("complete")}
              />
            )}
            <ActionRow label="Remove From List" destructive disabled={busy !== null} onClick={() => onRemove(sentItem)} />
          </ActionStack>
        </>
      )}

      {/* What reproduces it, on one line — four rows of it was the longest
          part of a report that says one thing. */}
      <p className="px-1 text-xs text-muted-foreground">
        {[report.context.route, report.context.build && `build ${report.context.build.slice(0, 7)}`, report.context.viewport, report.context.standalone ? "installed" : "browser"]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </ReadingPanel>
  )
}

function NewFeedbackPanel({
  userId,
  onCancel,
  onSent,
}: {
  userId: string
  onCancel: () => void
  onSent: (id: string, outcome: "sent" | "queued") => void | Promise<void>
}) {
  // Taken once, when the form opens: the page the pilot came from.
  const [context] = useState(captureContext)
  const [kind, setKind] = useState<FeedbackKind>("bug")
  const [area, setArea] = useState<FeedbackArea>(() => areaOf(context.route))
  const [title, setTitle] = useState("")
  const [details, setDetails] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const problem = feedbackProblem({ kind, area, title, details })

  const written = (): FeedbackDraft => ({
    id: newFeedbackId(),
    kind,
    area,
    title: title.trim(),
    details: details.trim(),
    context,
    writtenAt: Date.now(),
  })
  const send = async () => {
    if (problem || saving) return
    setSaving(true)
    setError(null)
    const draft = written()
    const outcome = await submitFeedback(userId, draft)
    setSaving(false)
    if (outcome === "rejected") {
      setError("The report could not be accepted. Check the title and details.")
      return
    }
    await onSent(draft.id, outcome)
  }

  return (
    <DetailFormPanel
      title="New Report"
      dirty
      canSave={!problem}
      saving={saving}
      status={problem}
      error={error}
      onSave={() => void send()}
      onCancel={onCancel}
      saveLabel="Send"
      unsaved={title.trim() || details.trim() ? "Report" : null}
      onKeep={async () => {
        if ((await submitFeedback(userId, written())) === "rejected") throw new Error("rejected")
      }}
    >
      <FormSection title="Report">
        <SelectRow
          label="Type"
          value={kind}
          onValueChange={setKind}
          options={FEEDBACK_KINDS.map((k) => ({ value: k, label: FEEDBACK_KIND_LABEL[k] }))}
        />
        <SelectRow
          label="Area"
          value={area}
          onValueChange={setArea}
          options={FEEDBACK_AREAS.map((a) => ({ value: a, label: a }))}
        />
        <SettingsRow
          label="Title"
          value={title}
          onChange={setTitle}
          placeholder="In a few words"
          required
          maxLength={FEEDBACK_LIMITS.title}
        />
      </FormSection>

      <FormSection title="Details">
        <DetailsField value={details} onChange={setDetails} />
      </FormSection>

      <FormSection title="Captured With It">
        <ReadOnlyRow label="Page" value={context.route} />
        <ReadOnlyRow label="Screen" value={context.viewport} />
        <ReadOnlyRow label="Build" value={context.build} />
      </FormSection>
    </DetailFormPanel>
  )
}

/**
 * What happened, what was expected — multi-line, growing with what is
 * written, sized by a hidden copy in the same grid cell (the flight form's
 * remarks rule: no `scrollHeight` read per key).
 */
function DetailsField({
  value,
  onChange,
  label = "Details",
  placeholder = "What happened, and what you expected",
  rows = 5,
}: {
  value: string
  onChange: (v: string) => void
  label?: string
  placeholder?: string
  rows?: number
}) {
  const text = "block w-full text-base leading-snug [grid-area:1/1] whitespace-pre-wrap break-words"
  return (
    <div className="grid px-4 py-3.5">
      <div aria-hidden className={cn(text, "invisible", rows >= 5 ? "min-h-[5lh]" : "min-h-[3lh]")}>
        {value + " "}
      </div>
      <textarea
        aria-label={label}
        placeholder={placeholder}
        rows={rows}
        maxLength={FEEDBACK_LIMITS.details}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          text,
          "h-full resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
        )}
      />
    </div>
  )
}
