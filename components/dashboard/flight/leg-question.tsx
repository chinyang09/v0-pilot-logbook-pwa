import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

/** What may have happened to a leg, and the capsule that records it. */
export function LegQuestion({ ask, action, label, onClick, warn }: { ask: string; action: string; label: string; onClick: () => void; warn?: boolean }) {
  return (
    <div className="mt-2 flex items-center justify-between gap-4">
      <span className={cn("min-w-0 truncate text-[13px]", warn ? "text-status-warning" : "text-muted-foreground")}>{ask}</span>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="control-surface grow-hit flex h-8 shrink-0 items-center gap-1 rounded-full pl-3 pr-2 text-[13px] font-medium text-foreground transition-colors"
      >
        {action}
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden />
      </button>
    </div>
  )
}
