"use client"

import { refreshSignRequests } from "@/hooks/data/use-sign-requests"
import { cancelSignLink, isOut } from "@/lib/signing/client"
import type { SignRequest } from "@/lib/signing/types"
import { cn } from "@/lib/utils"
import { formatDayAt } from "@/lib/utils/date"
import { showToast } from "@/lib/utils/undo-toast"

/** How a link is getting on, in a few words: "Sent 30 Dec · not opened yet". */
export function linkWords(r: SignRequest): { text: string; warn: boolean } {
  const day = (ms: number) => formatDayAt(ms, undefined, { weekday: false })
  if (r.state === "locked") return { text: "Link locked: wrong number five times", warn: true }
  if (r.state === "expired") return { text: `Link ran out ${day(r.expiresAt)}`, warn: false }
  return { text: `Sent ${day(r.createdAt)} · ${r.openedAt ? `opened ${day(r.openedAt)}` : "not opened yet"}`, warn: false }
}

export function LinkStatus({ request, className }: { request: SignRequest; className?: string }) {
  const { text, warn } = linkWords(request)
  return (
    <div className={cn("flex min-h-10 items-center justify-between gap-3 text-sm", className)}>
      <span className={warn ? "text-status-warning" : "text-muted-foreground"}>{text}</span>
      {isOut(request) && (
        <button
          type="button"
          className="-mr-2 h-9 shrink-0 rounded-full px-2 text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() =>
            void cancelSignLink(request.id)
              .then(() => {
                showToast("Link taken back")
                return refreshSignRequests()
              })
              .catch(() => showToast("Couldn't take it back. Try again."))
          }
        >
          Take Back
        </button>
      )}
    </div>
  )
}
