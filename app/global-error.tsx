"use client"

/**
 * What stands in for the whole app when its ROOT fails — with styles of its
 * own, because the stylesheet may be what did not load. A file of the app that
 * would not load is recovered from here too, as every other error screen does
 * (`ErrorScreen`): it said "Something went wrong" over one failed request,
 * and "Try Again" rendered the same missing code again.
 */

import { useEffect, useState } from "react"
import { NEEDS_CONNECTION, canRecoverFromChunkError, isChunkLoadError, recoverFromChunkError } from "@/lib/utils/chunk-recovery"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const [updating, setUpdating] = useState(() => isChunkLoadError(error) && canRecoverFromChunkError())
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (updating) {
      void recoverFromChunkError().then((ok) => {
        if (ok) return
        setOffline(true)
        setUpdating(false)
      })
    }
    else console.error("[App] The app's root failed:", error)
  }, [updating, error])

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#121417", // the dark sheet (--background, Graphite)
          color: "#e5e5e5",
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        <div style={{ textAlign: "center", padding: "2rem", maxWidth: "28rem" }}>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 600, marginBottom: "0.5rem" }}>
            {updating ? "Loading the latest version…" : offline ? NEEDS_CONNECTION.title : "Something went wrong"}
          </h2>
          {!updating && (
            <>
              <p
                style={{
                  fontSize: "0.875rem",
                  color: "#a3a3a3",
                  marginBottom: "1.5rem",
                }}
              >
                {offline ? NEEDS_CONNECTION.message : "The app couldn’t start. Your data is safe."}
              </p>
              <button
                onClick={() => (isChunkLoadError(error) ? window.location.reload() : reset())}
                style={{
                  padding: "0.5rem 1.25rem",
                  fontSize: "0.875rem",
                  fontWeight: 500,
                  backgroundColor: "#262626",
                  color: "#e5e5e5",
                  border: "1px solid #404040",
                  borderRadius: "999px",
                  cursor: "pointer",
                }}
              >
                Try Again
              </button>
            </>
          )}
        </div>
      </body>
    </html>
  )
}
