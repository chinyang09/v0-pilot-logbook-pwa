import Link from "next/link"
import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Not Found - OOOI",
}

/**
 * An address the app has no page for — in the app's own look, with the way
 * back. It was Next's stock 404 page: white, two titles, whatever the mode
 * (Muse audit, Dec 2026).
 */
export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-sm text-center">
        <h1 className="mb-1 text-lg font-semibold text-foreground">Page Not Found</h1>
        <p className="mb-6 text-sm text-muted-foreground">There&apos;s no page at this address. Your logbook is safe.</p>
        <Link
          href="/"
          className="control-surface control-surface-primary inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold"
        >
          Back to Flight Deck
        </Link>
      </div>
    </div>
  )
}
