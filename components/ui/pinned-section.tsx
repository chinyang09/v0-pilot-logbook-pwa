import type { ReactNode } from "react"
import { Star } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * A pinned group above a reference list's alphabet — Favorites, or Recent —
 * with the rule that sets it off from what follows. The aircraft, airports
 * and crew pages each wrote it twice (Dec 2026 audit), and their rules had
 * drifted (half strength under Favorites, full under Recent).
 */
export function PinnedSection({ kind, children }: { kind: "favorites" | "recent"; children: ReactNode }) {
  const favorites = kind === "favorites"
  return (
    <div className="space-y-1.5">
      <h2 className={cn("flex items-center gap-1 px-1 text-xs font-semibold uppercase", favorites ? "text-primary" : "text-muted-foreground")}>
        {favorites && <Star className="h-3 w-3 fill-primary" />}
        {favorites ? "Favorites" : "Recent"}
      </h2>
      <div className="space-y-1">{children}</div>
      <div className="my-4 border-t border-border" />
    </div>
  )
}
