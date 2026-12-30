"use client"

/**
 * Import & Export — the app's way in and out of the pilot's other records, a
 * nav destination of its own (the owner, Nov 2026). ONE drop zone: drop files
 * on it or tap it to choose them; it says what it reads, and the kind is told
 * from the file (`import-flow.tsx`). Export is a card of its own under it:
 * the logbook as pages to print and sign (`logbook-pdf.ts`) or a CSV file
 * (`logbook-csv.ts`), the hours named as the pilot's logbook rules name them.
 * Everything as one file (`lib/backup/`), dropped on the same zone to put back
 * what is missing: the server's plan keeps no backups.
 * Where a report and the logbook differ is a page of its own, a row under the
 * import that found it. Between them, the months ahead as a pilot reads a new roster, what the last
 * report changed, the company's crew logbook beside the pilot's own, and the
 * next days as a message for home.
 * Briefings are reached from the flight they belong to (the logbook card's
 * right swipe, the Flight Deck's flights card), not listed here.
 */

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Archive, ChevronRight, Download, FileText, FileUp, GitCompareArrows, Loader2 } from "lucide-react"
import { PageContainer } from "@/components/page-container"
import { FormSection } from "@/components/ui/form-section"
import { useImportPicker } from "@/components/import/unified-import-button"
import { refreshAllData } from "@/hooks/data/use-db"
import { useMainPanelFullWidth } from "@/lib/layout/panel-mode"
import { cn } from "@/lib/utils"
import { MonthAhead } from "@/components/import/month-ahead"
import { ShareRoster } from "@/components/import/share-roster"
import { CompanyLogbook } from "@/components/import/company-logbook"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { useDiscrepancies, useFlightChecks, usePersonnel } from "@/hooks/data"
import { setNextPageTransition } from "@/lib/layout/page-transition"
import { discrepancyLine, isComparison } from "@/lib/utils/roster/discrepancy-kinds"
import { useExperience } from "@/hooks/data/use-experience"
import { resolveSpan } from "@/lib/utils/calendar-period"
import { monthsBefore } from "@/lib/utils/experience"
import { pickSelfCard } from "@/lib/utils/self-card"
import { useAuth } from "@/components/providers/auth-provider"
import { usePreferences } from "@/components/providers/preferences-provider"
import { isLogged, logbookCsv, logbookCsvName } from "@/lib/utils/export/logbook-csv"
import { DocumentChangesList, FlightChangesList, RosterChangesList } from "@/components/import/roster-changes"
import { ReadOnlyRow } from "@/components/ui/settings-row"
import { useLastRoster } from "@/hooks/data/use-last-roster"
import { plural } from "@/lib/utils/string"
import { formatDayAt, formatDayRange } from "@/lib/utils/date"
import { formatZulu } from "@/lib/utils/tz-format"
import { showToast } from "@/lib/utils/undo-toast"
import { useAirportCode } from "@/hooks/use-airport-code"

/** Hand the browser a file to save. iOS's installed app offers it to the share sheet. */
function saveFile(name: string, data: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoked a moment later: Safari reads the URL after the click returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** When this device last made a backup. */
const BACKUP_AT = "ooo:backup-at"
function lastBackup(): number | null {
  try {
    return Number(localStorage.getItem(BACKUP_AT)) || null
  } catch {
    return null
  }
}

const READS = [
  ["Crew Schedule Report", "PDF or CSV"],
  ["Crew Logbook Report", "PDF or CSV"],
  ["Briefing Package", "PDF"],
  ["LogTen Pro Export", "TXT"],
  ["Your Backup", "JSON"],
] as const

/** The whole of it, the last twelve months, or a calendar year ("2026"). */
type Part = "all" | "months" | (string & {})

export default function ImportPage() {
  useMainPanelFullWidth(true)
  const { open, take, working, element } = useImportPicker({ onComplete: () => void refreshAllData() })
  const roster = useLastRoster()
  const [over, setOver] = useState(false)
  const { flights, before, today, typeOf, isLoading: flightsLoading } = useExperience()
  const { personnel } = usePersonnel()
  const { preferences } = usePreferences()
  const router = useRouter()
  const { discrepancies } = useDiscrepancies()
  const checks = useFlightChecks()
  // A comparison whose flight is gone is not on the page this row opens, so it is not counted here.
  const differs = useMemo(() => {
    const held = new Set(flights.map((f) => f.id))
    return discrepancyLine(discrepancies.filter((d) => !isComparison(d) || !d.flightLogId || held.has(d.flightLogId)), flights.some((f) => f.scheduleReportAt || f.logbookReportAt), new Set(checks.map((c) => c.flightId)).size)
  }, [discrepancies, flights, checks])
  const entries = useMemo(() => flights.filter(isLogged).length, [flights])
  const notFlown = flights.length - entries
  const exportLogbook = () => {
    if (entries === 0) return
    saveFile(logbookCsvName(), logbookCsv(flights, preferences.logging.authority, codes), "text/csv;charset=utf-8")
    showToast(`Logbook exported · ${entries} ${entries === 1 ? "entry" : "entries"}`)
  }
  // Years by name, the newest first, and only ones flown in: on 1 January
  // "This Year" was an empty book, and the year just finished was not offered.
  const parts = useMemo<MenuOption<Part>[]>(() => {
    const years = [...new Set(flights.filter(isLogged).map((f) => f.date.slice(0, 4)))].sort().reverse()
    const hint = "Earlier hours brought forward"
    return [{ value: "all", label: "Whole Logbook" }, { value: "months", label: "Last 12 Months", hint }, ...years.map((y) => ({ value: y, label: y, hint: y === years[years.length - 1] ? undefined : hint }))]
  }, [flights])
  const { user } = useAuth()
  const [backedUp, setBackedUp] = useState(() => lastBackup())
  const backUp = async () => {
    try {
      const [{ backupName }, { takeBackup }] = await Promise.all([import("@/lib/backup/backup"), import("@/lib/backup/store")])
      const file = await takeBackup(user?.callsign)
      saveFile(backupName(file.madeAt), JSON.stringify(file), "application/json")
      localStorage.setItem(BACKUP_AT, String(file.madeAt))
      setBackedUp(file.madeAt)
      showToast(`Backup made · ${plural(file.data.flights?.length ?? 0, "flight")}`)
    } catch (err) {
      console.error("[Export] Backup failed:", err)
      showToast("Couldn't make the backup")
    }
  }
  const [printing, setPrinting] = useState(false)
  const codes = useAirportCode()
  const printLogbook = async (part: Part) => {
    if (entries === 0 || printing) return
    setPrinting(true)
    try {
      // Read only when it is asked for: most visits here are to import.
      const { logbookPdf, logbookPdfName } = await import("@/lib/utils/export/logbook-pdf")
      const self = pickSelfCard(personnel ?? [])
      const year = /^\d{4}$/.test(part) ? resolveSpan(part, today) : null
      const made = await logbookPdf({
        flights,
        before,
        authority: preferences.logging.authority,
        pilot: { name: self?.name ?? "", licence: self?.licenceNumber || undefined },
        typeOf,
        codes,
        today: year?.toIso ?? today,
        from: year?.fromIso ?? (part === "months" ? monthsBefore(today, 12) : undefined),
      })
      saveFile(logbookPdfName(Date.now()), made.bytes, "application/pdf")
      showToast(`Logbook made · ${made.entries} ${made.entries === 1 ? "entry" : "entries"} on ${made.pages} pages`)
    } catch (err) {
      console.error("[Export] PDF failed:", err)
      showToast("Couldn't make the PDF")
    } finally {
      setPrinting(false)
    }
  }

  return (
    <PageContainer title="Import & Export">
      {element}
      <div className="@container px-panel pt-4">
        {/* Wide enough, two columns — what is brought in and sent out, and what
           the roster holds; one otherwise, the roster straight after its import. */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-2 @4xl:items-start">
          <div className="contents @4xl:flex @4xl:flex-col @4xl:gap-4">
            <div className="order-1 space-y-4">
              <FormSection title="Import">
                <button
                  type="button"
                  onClick={open}
                  disabled={working}
                  onDragOver={(e) => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = "copy"
                    if (!over) setOver(true)
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setOver(false)
                    if (!working) take(Array.from(e.dataTransfer.files))
                  }}
                  aria-label="Choose files to import, or drop them here"
                  className={cn(
                    "m-3 flex w-[calc(100%-1.5rem)] flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors",
                    over ? "border-primary bg-primary/10" : "border-border hover:bg-secondary/40 active:bg-secondary/40",
                  )}
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary">
                    {working ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileUp className="h-5 w-5 text-muted-foreground" />}
                  </span>
                  <span className="text-sm font-semibold">{working ? "Reading…" : over ? "Drop to Import" : "Drop Files or Tap to Choose"}</span>
                  <span className="grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-left text-xs">
                    {READS.map(([label, kind]) => (
                      <span key={label} className="contents">
                        <span className="text-foreground">{label}</span>
                        <span className="text-right text-muted-foreground">{kind}</span>
                      </span>
                    ))}
                  </span>
                </button>
              </FormSection>
              {/* What an import leaves to weigh: it had a sidebar row of its own, and is read about once a month. */}
              <FormSection>
                <button
                  type="button"
                  onClick={() => {
                    setNextPageTransition("push")
                    router.push("/discrepancies", { scroll: false })
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50"
                >
                  <GitCompareArrows className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">Discrepancies</span>
                    {differs.text && <span className={cn("block truncate text-xs", differs.asks ? "text-status-warning" : "text-muted-foreground")}>{differs.text}</span>}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </FormSection>
            </div>
            <div className="order-3">
              <ShareRoster />
            </div>
            <div className="order-4">
              <FormSection title="Export">
                <ChoicePicker
                  label="Logbook as PDF"
                  value={"" as Part}
                  options={parts}
                  onValueChange={(part) => void printLogbook(part)}
                  disabled={entries === 0 || printing}
                  className="row-divider flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50 disabled:opacity-60"
                >
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">Logbook as PDF</span>
                    <span className="block truncate text-xs text-muted-foreground">{printing ? "Making the pages…" : "To print and sign"}</span>
                  </span>
                  {printing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                </ChoicePicker>
                <button
                  type="button"
                  onClick={exportLogbook}
                  disabled={entries === 0}
                  className="row-divider flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50 disabled:opacity-60"
                >
                  <Download className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">Logbook as CSV</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {flightsLoading ? "Reading the logbook…" : entries === 0 ? "Nothing logged yet" : `${entries} ${entries === 1 ? "entry" : "entries"} in UTC${notFlown > 0 ? ` · ${notFlown} unflown not included` : ""}`}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => void backUp()}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50"
                >
                  <Archive className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">Full Backup</span>
                    <span className="block truncate text-xs text-muted-foreground" suppressHydrationWarning>
                      {backedUp ? `Last made ${formatDayAt(backedUp)}` : "Crew, notes and signatures too"}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </FormSection>
            </div>
          </div>
          <div className="order-2 space-y-4 empty:hidden">
            <MonthAhead />
            {roster && (
              <FormSection title="Last Roster">
                {roster.generatedAt !== null && <ReadOnlyRow label="Report Generated" value={`${formatDayAt(roster.generatedAt, "UTC")} ${formatZulu(roster.generatedAt, preferences.display)}`} />}
                <ReadOnlyRow label="Covers" value={formatDayRange(roster.range.start, roster.range.end)} />
                {roster.changes.length > 0 ? (
                  <RosterChangesList changes={roster.changes} rowClassName="row-divider px-4 py-3" />
                ) : (
                  !roster.flights?.length && <ReadOnlyRow label="Changes" value="None" />
                )}
                {roster.flights && roster.flights.length > 0 && <FlightChangesList flights={roster.flights} rowClassName="row-divider px-4 py-3" />}
                {roster.documents && roster.documents.length > 0 && <DocumentChangesList documents={roster.documents} rowClassName="row-divider px-4 py-3" />}
              </FormSection>
            )}
            <CompanyLogbook flights={flights} />
          </div>
        </div>
      </div>
    </PageContainer>
  )
}
