"use client"

/**
 * Reading a photo's times — the app's founding action — apart from any one
 * button (the re-audit, 22 Dec 2026: "photo as the primary action").
 *
 * The flight form owns ONE reader (`usePhotoReader`) and every way a photo
 * reaches it calls `read(file)`: the camera in the form's header, the "Read
 * Times from Photo" row above the four times (`PhotoTimesRow`), the Capture
 * Times shortcut and a photo SHARED into the installed app (`photo-intent.ts`).
 * One progress surface, one set of messages, one haptic.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { usePhotoInputs } from "@/components/photo-inputs"
import { Camera, Images } from "lucide-react"
import {
  extractTextFromImage,
  extractFlightData,
  validateExtractedData,
  unsureTimes,
  timesRead,
  warmOCR,
  type ExtractedFlightData,
} from "@/lib/ocr"
import { ImportStatusDialog } from "@/components/import/import-status-dialog"
import { haptic } from "@/lib/utils/haptics"
import { cn } from "@/lib/utils"

/** What a read found besides its values: the times it was unsure of. */
export interface PhotoReadNotes {
  unsure: Array<"outTime" | "offTime" | "onTime" | "inTime">
}

/**
 * A photo the reader found no time in. It used to close the dialog with
 * nothing filled and nothing said (Muse audit, Dec 2026) — in a logbook the
 * silence reads as "done". It names what the reader knows instead.
 */
export const NO_TIMES_READ =
  "Couldn't read times from this photo. It reads the MCDU AOC voyage report and the EFB Time Summary, with the whole screen in the frame."

export interface PhotoReader {
  /** Read a photo; the result goes to the reader's `onDataExtracted`. */
  read: (file: File) => Promise<void>
  busy: boolean
  /** The progress / error dialog — rendered once, by the reader's owner. */
  dialog: React.ReactNode
}

export function usePhotoReader(onDataExtracted: (data: ExtractedFlightData, notes: PhotoReadNotes) => void): PhotoReader {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ percent: number; stage: string; detail?: string } | null>(null)
  const [showDialog, setShowDialog] = useState(false)
  // A failed read stays on screen until it is dismissed. It used to show as
  // "Error" for two seconds and close itself — gone before it could be read.
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const onDataRef = useRef(onDataExtracted)
  useEffect(() => {
    onDataRef.current = onDataExtracted
  })
  const busyRef = useRef(false)

  const read = useCallback(async (file: File) => {
    if (busyRef.current || !file.type.startsWith("image/")) return
    busyRef.current = true
    setBusy(true)
    setErrorMsg(null)
    setShowDialog(true)
    setProgress({ percent: 30, stage: "Reading", detail: "Reading times…" })
    try {
      // Extract with geometry. The service caps the size itself — for an
      // upload it re-encodes at OCR_MAX_SIDE, on the device it decodes
      // straight to that size, without a JPEG round trip in between.
      const ocrResults = await extractTextFromImage(file)
      setProgress({ percent: 70, stage: "Analyzing", detail: "Extracting times…" })
      const flightData = extractFlightData(ocrResults)
      const validation = validateExtractedData(flightData)
      if (validation.issues.length) console.log("[OCR] Warnings:", validation.issues)

      if (timesRead(flightData) === 0) {
        // Nothing to fill: the dialog stays, saying so, until it is dismissed.
        setProgress(null)
        setErrorMsg(NO_TIMES_READ)
        return
      }
      // Straight into the form — the filled rows are the confirmation, with
      // the times the read was unsure of marked on their rows and a toast
      // that says how many were read (and takes them back). A tap the pilot
      // can feel: they took the photo and are waiting on it, phone in hand.
      onDataRef.current(flightData, { unsure: unsureTimes(flightData) })
      haptic("tap")
      setShowDialog(false)
    } catch (error) {
      console.error("OCR failed:", error)
      setErrorMsg(error instanceof Error ? error.message : "The photo couldn't be read.")
    } finally {
      busyRef.current = false
      setBusy(false)
      setProgress(null)
    }
  }, [])

  const dialog = (
    // The app's one progress surface — the same dialog a report import
    // shows — rather than a stock dialog with a bare progress bar.
    <ImportStatusDialog
      open={showDialog}
      onOpenChange={(open) => {
        if (!open && !busyRef.current) setShowDialog(false)
      }}
      progress={progress}
      errorMsg={errorMsg}
      summary={null}
      context="Photo"
      onDone={() => {
        setShowDialog(false)
        setErrorMsg(null)
      }}
    />
  )

  return { read, busy, dialog }
}

/**
 * The photo as the FORM's first offer for its times: a row right above Out,
 * Off, On and In — "Read Times from Photo", one tap to the camera, and the
 * library beside it. Shown while any of the four is still to fill (a row
 * that offers to fill a finished record would only be a row to step over).
 */
export function PhotoTimesRow({
  onFile,
  busy,
  rowRef,
  lit = false,
}: {
  onFile: (file: File) => void
  busy: boolean
  rowRef?: React.Ref<HTMLDivElement>
  /** Asked for from outside (the Capture Times shortcut, a deck card): lit for a moment. */
  lit?: boolean
}) {
  const { cameraId, libraryId, inputs, keyOpens } = usePhotoInputs(onFile)
  return (
    <div ref={rowRef} className="flex items-center gap-2 px-4 py-2.5 row-divider" data-photo-row="">
      {inputs}
      <label
        htmlFor={cameraId}
        role="button"
        tabIndex={0}
        aria-disabled={busy || undefined}
        onPointerDown={() => warmOCR()}
        onKeyDown={keyOpens(cameraId)}
        className={cn(
          "control-surface control-surface-primary flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold transition-shadow duration-300",
          busy && "pointer-events-none opacity-60",
          lit && "ring-2 ring-primary ring-offset-2 ring-offset-background",
        )}
      >
        <Camera className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className="truncate">Read Times from Photo</span>
      </label>
      <label
        htmlFor={libraryId}
        role="button"
        tabIndex={0}
        aria-label="Choose a photo"
        aria-disabled={busy || undefined}
        onPointerDown={() => warmOCR()}
        onKeyDown={keyOpens(libraryId)}
        className={cn(
          "control-surface flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full",
          busy && "pointer-events-none opacity-60",
        )}
      >
        <Images className="h-[18px] w-[18px]" aria-hidden />
      </label>
    </div>
  )
}
