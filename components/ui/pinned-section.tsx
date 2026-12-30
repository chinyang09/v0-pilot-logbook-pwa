import type { ReactNode } from "react"
import { Star } from "lucide-react"

/**
 * A pinned group above a reference list's alphabet — Favorites, or Recent — as
 * every other group of the app: its caption, then its tiles (`FormSection`'s).
 */
export function PinnedSection({ kind, children }: { kind: "favorites" | "recent"; children: ReactNode }) {
  const favorites = kind === "favorites"
  return (
    <section>
      <h2 className="flex min-h-5 items-center gap-1.5 px-4 pb-2 text-[13px] font-medium text-muted-foreground">
        {favorites && <Star className="h-3 w-3 fill-current" aria-hidden />}
        {favorites ? "Favorites" : "Recent"}
      </h2>
      <div className="tile-stack">{children}</div>
    </section>
  )
}
