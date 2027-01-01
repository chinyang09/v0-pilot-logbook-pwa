"use client"

/**
 * Recently Deleted — everything you deleted, for 30 days.
 *
 * Deleting is now one tap with no countdown, so "gone" has to mean "gone from
 * the lists", not "destroyed". Every delete in the app is a SOFT delete: the
 * row drops out of every list, every total and every import match, and lands
 * here until its 30 days are up (`DELETED_RETENTION_MS`). One tap puts it back
 * exactly as it was.
 *
 * That is the trade the countdown used to make, moved to a better place. A
 * timed arm asked you to wait ten seconds every time you deleted something on
 * purpose, and gave you nothing at all once the ten seconds had passed. A
 * holding area costs nothing on the way out and is still there tomorrow.
 *
 * Rows are grouped by WHAT they are, because the four kinds are not
 * interchangeable — you come here looking for a flight, or for the aircraft
 * you removed by accident, and a single mixed list makes you read all of it.
 * Each row states how long it has left, because after that it really is
 * destroyed: the sweep runs on load, so what you can see here is exactly what
 * is still recoverable.
 *
 * MAIN / DETAIL, like every other page: tapping an item opens what it WAS —
 * its details, when it was deleted, how long it is kept — with Restore and
 * Delete forever, in the detail panel. The swipe keeps both for the quick
 * case; the panel is where you check it is the one you want back.
 */

import { DUTY_TYPE_LABEL } from "@/components/duty-card-body"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Trash2, RotateCcw, Plane, Users, BadgeCheck, CalendarClock } from "lucide-react"
import { AnimatePresence, motion } from "framer-motion"
import { mutate } from "swr"
import { PageContainer } from "@/components/page-container"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { Card, CardContent } from "@/components/ui/card"
import { SwipeableCard } from "@/components/swipeable-card"
import { FlightCardBody } from "@/components/flight-card-body"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useDBReady } from "@/hooks/data"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { NOTHING_TO_SELECT, useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import type { ScheduleEntry } from "@/types/entities/roster.types"
import { isWholeDayDuty } from "@/lib/utils/roster/duty-runs"
import { shownClock, shownDay, type ShownClock } from "@/lib/utils/shown-time"
import { useStamp } from "@/hooks/use-stamp"
import { formatDay, formatYMDMedium } from "@/lib/utils/date"
import { showToast } from "@/lib/utils/undo-toast"
import { LIST_ITEM_TRANSITION } from "@/lib/motion"
import {
  getDeletedFlights,
  restoreFlight,
  permanentlyDeleteFlight,
  purgeExpiredDeletedFlights,
  getDeletedPersonnel,
  restorePersonnel,
  permanentlyDeletePersonnel,
  purgeExpiredDeletedPersonnel,
  getDeletedCurrency,
  restoreCurrency,
  permanentlyDeleteCurrency,
  purgeExpiredDeletedCurrency,
  getDeletedAircraftReferences,
  restoreAircraftInDatabase,
  permanentlyDeleteAircraftFromDatabase,
  purgeExpiredDeletedAircraftReferences,
  getDeletedScheduleEntries,
  restoreScheduleEntry,
  purgeScheduleEntry,
  purgeExpiredDeletedScheduleEntries,
  normalizeAircraft,
  type FlightLog,
} from "@/lib/db"
import { syncService } from "@/lib/sync"
import {
  DELETED_RETENTION_MS,
  retentionDaysLeft,
  retentionLabel,
} from "@/lib/utils/retention"
import { cn } from "@/lib/utils"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/** One deleted thing, flattened so the page can treat all four the same. */
type Binned = {
  id: string
  kind: "flight" | "aircraft" | "crew" | "currency" | "duty"
  deletedAt: number
  /** What the row shows. A flight gets the shared card body; the rest are text. */
  flight?: FlightLog
  duty?: ScheduleEntry
  title?: string
  subtitle?: string
  /** What the detail panel lists — label, value — beyond the row. */
  details: [string, string][]
}

/** One selection for every kind: ids from different tables can collide. */
const binKey = (row: Pick<Binned, "kind" | "id">) => `${row.kind}:${row.id}`

/** Drop the empty pairs, so a panel lists only what the record holds. */
const filled = (pairs: [string, string | null | undefined][]): [string, string][] =>
  pairs.filter((p): p is [string, string] => !!p[1])

const SECTIONS = [
  { kind: "flight", label: "Flights", noun: "Flight", icon: Plane },
  { kind: "aircraft", label: "Aircraft", noun: "Aircraft", icon: Plane },
  { kind: "crew", label: "Crew", noun: "Crew member", icon: Users },
  { kind: "currency", label: "Currencies", noun: "Currency", icon: BadgeCheck },
  { kind: "duty", label: "Duties", noun: "Duty", icon: CalendarClock },
] as const

/**
 * Restore / destroy, per kind.
 *
 * A lookup rather than a switch at each call site: the page has three places
 * that need "do the right thing for this row" (restore, delete forever, and the
 * load sweep), and a switch in each is where the four kinds drift apart.
 */
const OPS: Record<
  Binned["kind"],
  {
    restore: (id: string) => Promise<unknown>
    destroy: (id: string) => Promise<unknown>
    purgeExpired: () => Promise<unknown>
  }
> = {
  flight: {
    restore: restoreFlight,
    destroy: permanentlyDeleteFlight,
    purgeExpired: purgeExpiredDeletedFlights,
  },
  // The aircraft LIST is the reference database, not the user `aircraft`
  // table — that is what the aircraft page deletes from. It has no sync queue,
  // so this pair is local to the device, which is what deleting a custom
  // aircraft has always meant.
  aircraft: {
    restore: restoreAircraftInDatabase,
    destroy: permanentlyDeleteAircraftFromDatabase,
    purgeExpired: purgeExpiredDeletedAircraftReferences,
  },
  crew: {
    restore: restorePersonnel,
    destroy: permanentlyDeletePersonnel,
    purgeExpired: purgeExpiredDeletedPersonnel,
  },
  currency: {
    restore: restoreCurrency,
    destroy: permanentlyDeleteCurrency,
    purgeExpired: purgeExpiredDeletedCurrency,
  },
  // Roster duties — standby, ground, leave, off. These used to be HARD
  // deletes on the reasoning that the next report regenerates them, which
  // stopped being true once they became hand-editable.
  duty: {
    restore: restoreScheduleEntry,
    destroy: purgeScheduleEntry,
    purgeExpired: purgeExpiredDeletedScheduleEntries,
  },
}

async function loadBinned(): Promise<Binned[]> {
  const [flights, aircraft, crew, currencies, duties] = await Promise.all([
    getDeletedFlights(),
    getDeletedAircraftReferences(),
    getDeletedPersonnel(),
    getDeletedCurrency(),
    getDeletedScheduleEntries(),
  ])

  // Most recently deleted first in every section — what you are most likely here for.
  const all: Binned[] = [
    ...flights.map((f): Binned => ({
      id: f.id,
      kind: "flight",
      deletedAt: f.deletedAt ?? 0,
      flight: f,
      title: f.flightNumber || "Flight",
      // The flight card says it all — date, times, route, aircraft, crew.
      details: [],
    })),
    ...aircraft.map((a): Binned => {
      // The reference row stores its detail as a JSON blob; `normalizeAircraft`
      // is the one place that knows how to read it.
      const ac = (() => {
        try {
          return normalizeAircraft(JSON.parse(a.data));
        } catch {
          return null;
        }
      })();
      return {
        // Keyed by registration — the reference table's primary key.
        id: a.registration,
        kind: "aircraft",
        deletedAt: a.deletedAt ?? 0,
        title: a.registration || "Aircraft",
        subtitle: [ac?.typecode, ac?.operator].filter(Boolean).join(" · "),
        details: filled([
          ["Registration", a.registration],
          ["Type", ac?.typecode],
          ["Operator", ac?.operator],
        ]),
      };
    }),
    ...crew.map((c): Binned => ({
      id: c.id,
      kind: "crew",
      deletedAt: c.deletedAt ?? 0,
      title: c.name || "Crew Member",
      subtitle: [c.crewId, c.roles?.join(", ")].filter(Boolean).join(" · "),
      details: filled([
        ["Name", c.name],
        ["Crew ID", c.crewId],
        ["Roles", c.roles?.join(", ")],
      ]),
    })),
    ...currencies.map((c): Binned => ({
      id: c.id,
      kind: "currency",
      deletedAt: c.deletedAt ?? 0,
      title: c.description || c.code || "Currency",
      subtitle: c.expiryDate ? `Expires ${formatDay(c.expiryDate)}` : undefined,
      details: filled([
        ["Name", c.description],
        ["Code", c.code],
        ["Expires", c.expiryDate ? formatYMDMedium(c.expiryDate) : null],
      ]),
    })),
    ...duties.map((d): Binned => ({
      id: d.id,
      kind: "duty",
      deletedAt: d.deletedAt ?? 0,
      duty: d,
      title: d.dutyCode || DUTY_TYPE_LABEL[d.dutyType],
      details: [],
    })),
  ]
  return all.sort((a, b) => b.deletedAt - a.deletedAt)
}

/** A duty's own words, on the clock the pilot reads now: the rows were read before the settings were. */
function withDutyTimes(row: Binned, display: ShownClock): Binned {
  const d = row.duty
  if (!d) return row
  const timed = d.reportTime && d.debriefTime && !isWholeDayDuty(d)
  const day = !d.date ? null : timed ? shownDay({ date: d.date, outTime: d.reportTime }, display.useZuluTime ?? true) : d.date
  const window = timed
    ? [d.reportTime, d.debriefTime].map((t) => shownClock(d.date, t, display, d.reportTime)).join("–")
    : null
  return {
    ...row,
    subtitle: [day ? formatDay(day) : null, window].filter(Boolean).join(" · "),
    details: filled([
      ["Code", d.dutyCode],
      ["Type", DUTY_TYPE_LABEL[d.dutyType]],
      ["Date", day ? formatYMDMedium(day) : null],
      ["Window", window],
    ]),
  }
}

export default function RecentlyDeletedPage() {
  const { isReady } = useDBReady()
  const { preferences } = usePreferences()
  const stamp = useStamp()
  const [loaded, setRows] = useState<Binned[] | null>(null)
  /** Not read, which is not "Nothing Deleted". */
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const { display } = preferences
  const rows = useMemo(() => loaded?.map((r) => withDutyTimes(r, display)) ?? null, [loaded, display])

  // Sweep the expired FIRST, then read what's left, so a row whose window has
  // closed is never offered as restorable.
  useEffect(() => {
    if (!isReady) return
    let cancelled = false
    Promise.all(Object.values(OPS).map((op) => op.purgeExpired()))
      .then(() => loadBinned())
      .then((binned) => {
        if (cancelled) return
        setRows(binned)
        setFailed(false)
      })
      .catch((error) => {
        console.error("[RecentlyDeleted] Load failed:", error)
        if (!cancelled) {
          setRows([])
          setFailed(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [isReady, tries])

  // By KIND and id: ids from different tables can collide, and dropping by id
  // alone took a same-id row of another kind off the page with it.
  const drop = useCallback((row: Binned) => {
    setRows((prev) => prev?.filter((r) => binKey(r) !== binKey(row)) ?? prev)
  }, [])
  /** A row whose restore or destroy failed, back on the page — it is still in the bin. */
  const putBack = useCallback((row: Binned) => {
    setRows((prev) => (prev && !prev.some((r) => binKey(r) === binKey(row)) ? [...prev, row].sort((a, b) => b.deletedAt - a.deletedAt) : prev))
  }, [])

  const handleRestore = useCallback(
    async (row: Binned) => {
      drop(row)
      try {
        await OPS[row.kind].restore(row.id)
      } catch (error) {
        console.error("[RecentlyDeleted] Restore failed:", error)
        putBack(row)
        showToast(`Couldn't restore ${row.title || "it"} — try again`)
        return
      }
      // Every list reads a cached copy; without this the restored row only
      // reappears after a reload.
      await mutate((key) => typeof key === "string" && key.startsWith("idb:"))
      if (navigator.onLine) syncService.fullSync()
    },
    [drop, putBack]
  )

  const handleDeleteForever = useCallback(
    async (row: Binned) => {
      drop(row)
      try {
        await OPS[row.kind].destroy(row.id)
      } catch (error) {
        console.error("[RecentlyDeleted] Delete failed:", error)
        putBack(row)
        showToast(`Couldn't delete ${row.title || "it"} — try again`)
        return
      }
      if (navigator.onLine) syncService.fullSync()
    },
    [drop, putBack]
  )

  const isLoading = rows === null
  const isEmpty = !isLoading && rows.length === 0

  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const selected = useMemo(
    () => (selectedId ? rows?.find((r) => binKey(r) === selectedId) ?? null : null),
    [rows, selectedId]
  )
  const openRow = useCallback((row: Binned) => setSelectedId(binKey(row)), [setSelectedId])

  // Restoring or destroying the open item closes its panel along with the row.
  const restoreSelected = useCallback(
    async (row: Binned) => {
      setSelectedId(null)
      await handleRestore(row)
    },
    [handleRestore, setSelectedId]
  )
  const destroySelected = useCallback(
    async (row: Binned) => {
      setSelectedId(null)
      await handleDeleteForever(row)
    },
    [handleDeleteForever, setSelectedId]
  )

  useEffect(() => {
    setDetailContent(
      selected ? (
        <ReadingPanel key={binKey(selected)} title={selected.title || "Deleted Item"}>
          {selected.flight && (
            <div className="rounded-xl border bg-card px-3 py-1 opacity-60">
              <FlightCardBody
                flight={selected.flight}
                displayPrefs={preferences.display}
                showStatusIcons={false}
              />
            </div>
          )}
          {selected.details.length > 0 && (
            <FormSection title={SECTIONS.find((s) => s.kind === selected.kind)?.noun ?? "Item"}>
              {selected.details.map(([label, value]) => (
                <ReadOnlyRow key={label} label={label} value={value} />
              ))}
            </FormSection>
          )}
          <FormSection title="Deleted">
            <ReadOnlyRow label="On" value={stamp(selected.deletedAt)} />
            <ReadOnlyRow
              label="Kept"
              value={retentionLabel(selected.deletedAt, Date.now(), DELETED_RETENTION_MS)}
            />
          </FormSection>
          <ActionStack>
            <ActionRow label="Restore" primary onClick={() => restoreSelected(selected)} />
            <ActionRow label="Delete Forever" destructive onClick={() => destroySelected(selected)} />
          </ActionStack>
        </ReadingPanel>
      ) : isEmpty ? (
        NOTHING_TO_SELECT
      ) : null
    )
  }, [selected, isEmpty, preferences.display, stamp, restoreSelected, destroySelected, setDetailContent])

  return (
    <PageContainer flat title="Bin">
      <div className="px-panel pt-3 space-y-4">
        {!isLoading && !isEmpty && (
          <p className="px-1 text-xs text-muted-foreground">
            Kept 30 days
          </p>
        )}

        {isLoading && (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-xl" />
            ))}
          </div>
        )}

        {!isLoading &&
          SECTIONS.map(({ kind, label }) => {
            const section = rows.filter((r) => r.kind === kind)
            if (section.length === 0) return null
            return (
              <section key={kind} className="space-y-2 pt-1">
                <h2 className="px-4 text-[13px] font-medium text-muted-foreground">
                  {label}
                </h2>
                <AnimatePresence initial={false} mode="popLayout">
                  {section.map((row) => {
                    const daysLeft = retentionDaysLeft(
                      row.deletedAt,
                      Date.now(),
                      DELETED_RETENTION_MS
                    )
                    return (
                      <motion.div
                        key={binKey(row)}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={LIST_ITEM_TRANSITION}
                      >
                        <SwipeableCard
                          id={`bin-${row.id}`}
                          onClick={() => openRow(row)}
                          openLabel={`Open ${row.title}`}
                          actions={[
                            {
                              icon: <RotateCcw className="h-5 w-5" />,
                              label: "Restore",
                              onClick: () => handleRestore(row),
                              variant: "secondary",
                            },
                            {
                              icon: <Trash2 className="h-5 w-5" />,
                              ariaLabel: "Delete permanently",
                              onClick: () => handleDeleteForever(row),
                              variant: "destructive",
                            },
                          ]}
                        >
                          <Card
                            className={cn(
                              "relative cursor-pointer bg-card press-card py-0 transition-colors",
                              // Lit only where the panel beside the list shows it.
                              isDesktop && selectedId === binKey(row) && SELECTED_ROW
                            )}
                          >
                            <CardContent className="px-3 py-1">
                              {/* Muted, because this is not one of your records
                                  any more — it is one you can have back. */}
                              <div className="opacity-60">
                                {row.flight ? (
                                  <FlightCardBody
                                    flight={row.flight}
                                    displayPrefs={preferences.display}
                                    showStatusIcons={false}
                                  />
                                ) : (
                                  <div className="py-2">
                                    <div className="text-sm font-medium text-foreground">
                                      {row.title}
                                    </div>
                                    {/* Reserves its line whether or not there
                                        is a subtitle, so rows in a section are
                                        all the same height. */}
                                    <div className="min-h-[1.25em] text-xs leading-tight text-muted-foreground">
                                      {row.subtitle}
                                    </div>
                                  </div>
                                )}
                              </div>
                              {/* Only what is LEFT: when it was deleted is in
                                  its panel, and the two summed to 30 on every
                                  card. */}
                              <div className="mt-1 flex items-baseline justify-end gap-2 px-0 pb-2 text-[11px]">
                                <span
                                  className={cn(
                                    "tabular-nums",
                                    daysLeft <= 3
                                      ? "text-status-warning"
                                      : "text-muted-foreground"
                                  )}
                                >
                                  {retentionLabel(
                                    row.deletedAt,
                                    Date.now(),
                                    DELETED_RETENTION_MS
                                  )}
                                </span>
                              </div>
                            </CardContent>
                          </Card>
                        </SwipeableCard>
                      </motion.div>
                    )
                  })}
                </AnimatePresence>
              </section>
            )
          })}

        {isEmpty && (
          <EmptyState
            icon={Trash2}
            title={failed ? "Couldn't Read the Bin" : "Nothing Deleted"}
            description={failed ? undefined : "Kept 30 days."}
            action={
              failed && (
                <Button size="sm" onClick={() => setTries((n) => n + 1)}>
                  Retry
                </Button>
              )
            }
          />
        )}
      </div>
    </PageContainer>
  )
}
