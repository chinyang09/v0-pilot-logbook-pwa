/**
 * The PDF reader (`unpdf`), a chunk of its own: fetched when a PDF is first
 * read, which is too late with no signal — a briefing saved to the phone at
 * the gate answered "Loading chunk 1907 failed" in the air (the audit, 25 Dec
 * 2026). So a page that takes PDFs has it fetched ahead, once per build; the
 * service worker keeps it from then on.
 */

import { whenIdle } from "@/lib/utils/idle"

const WARMED_KEY = "ooo:pdf-reader"
const BUILD = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || ""

export const PDF_READER_MISSING = "The PDF reader is not on this device yet. Open this page once with a connection and it reads PDFs without one."

/** The reader, or an error a pilot can act on. */
export async function loadPdfReader<T>(): Promise<T> {
  try {
    const mod = await import("unpdf")
    // The reader proper is a second chunk, which unpdf would fetch only with the first PDF.
    await mod.getResolvedPDFJS()
    return mod as T
  } catch {
    throw new Error(PDF_READER_MISSING)
  }
}

let asked = false
/** Fetch it now, at idle, so it is here without a signal. Once per build. Mobile data will do — a pilot at the gate has nothing else — but not with Data Saver on. */
export function warmPdfReader(): void {
  if (asked || typeof window === "undefined") return
  asked = true
  whenIdle(() => {
    try {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (!navigator.onLine || connection?.saveData) return
      if (BUILD && localStorage.getItem(WARMED_KEY) === BUILD) return
      void loadPdfReader()
        .then(() => BUILD && localStorage.setItem(WARMED_KEY, BUILD))
        .catch(() => {
          asked = false
        })
    } catch {
      // No storage: it is fetched with the first PDF, as before.
    }
  }, 6000)
}
