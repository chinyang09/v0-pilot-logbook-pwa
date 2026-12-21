"use client"

/**
 * Settings › Storage & Offline (Muse audit, Dec 2026): what the device keeps
 * and whether the app works without a network — which nothing told the pilot.
 * The app asks for persistent storage (`lib/storage/durability.ts`), fetches
 * the offline photo reader when it may (`lib/ocr/offline-download.ts`), and
 * syncs in the background; this panel says how each stands, and offers the
 * photo reader's download by hand (on a metered network it waits otherwise).
 *
 * Matters most on iPad, where Safari can clear the storage of an app that has
 * not been opened for a while unless the storage is kept.
 */

import type React from "react"
import { useCallback, useEffect, useState } from "react"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { Button } from "@/components/ui/button"
import { checkOCRModelsCached, ensureOCRModelsCached } from "@/lib/ocr"
import { readStorage, requestPersistentStorage, type StorageReading } from "@/lib/storage/durability"
import { useSyncState, describeSync } from "@/components/sync-status"

type OcrState = "checking" | "ready" | "missing" | "downloading" | "failed"

const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`)

/** "Just now", "5 min ago", "3 h ago", or the date. */
function since(ms: number, now = Date.now()): string {
  const min = Math.round((now - ms) / 60_000)
  if (min < 1) return "Just now"
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

function Row({
  label,
  description,
  value,
  action,
}: {
  label: string
  description?: string
  value?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3.5 row-divider">
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </span>
      {action ?? <span className="shrink-0 text-muted-foreground">{value}</span>}
    </div>
  )
}

export function StorageOfflineSection() {
  const [storage, setStorage] = useState<StorageReading | null>(null)
  const [ocr, setOcr] = useState<OcrState>("checking")
  const [lastSync, setLastSync] = useState<number | null | undefined>(undefined)
  const { status, pending } = useSyncState()

  const readAll = useCallback(async () => {
    const persisted = await requestPersistentStorage()
    setStorage(await readStorage(persisted))
    const { allCached } = await checkOCRModelsCached()
    setOcr((s) => (s === "downloading" ? s : allCached ? "ready" : "missing"))
    const { getLastSyncTime } = await import("@/lib/db")
    setLastSync(await getLastSyncTime().catch(() => null))
  }, [])

  useEffect(() => {
    void readAll()
  }, [readAll, status])

  const download = useCallback(async () => {
    setOcr("downloading")
    const result = await ensureOCRModelsCached()
    setOcr(result.success ? "ready" : "failed")
    const persisted = await requestPersistentStorage()
    setStorage(await readStorage(persisted))
  }, [])

  const kept =
    storage?.persisted === true
      ? "Kept on this device"
      : storage?.persisted === false
        ? "The browser may clear it when space runs low"
        : undefined

  return (
    <ReadingPanel title="Storage & Offline" description="What this device keeps, and what works without a network.">
      <FormSection>
        <Row
          label="Storage"
          description={kept}
          value={storage?.usage != null ? megabytes(storage.usage) : "-"}
        />
        <Row
          label="Offline Photo Reading"
          description={
            ocr === "ready"
              ? "Times can be read from a photo with no network."
              : ocr === "failed"
                ? "The download didn't finish. It needs a network."
                : "About 28 MB. Downloaded on Wi-Fi, or now by hand."
          }
          action={
            ocr === "ready" ? (
              <span className="shrink-0 text-muted-foreground">Ready</span>
            ) : ocr === "checking" ? (
              <span className="shrink-0 text-muted-foreground">…</span>
            ) : (
              <Button
                variant="outline"
                className="h-11 shrink-0 px-4"
                disabled={ocr === "downloading" || status === "offline"}
                onClick={() => void download()}
              >
                {ocr === "downloading" ? "Downloading…" : ocr === "failed" ? "Try Again" : "Download"}
              </Button>
            )
          }
        />
        <Row
          label="Last Sync"
          description={describeSync(status, pending)}
          value={lastSync === undefined ? "-" : lastSync === null ? "Never" : since(lastSync)}
        />
      </FormSection>
    </ReadingPanel>
  )
}
