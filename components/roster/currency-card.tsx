/**
 * One currency as a ROW of a grouped list — name over its code, the days left
 * over the expiry date.
 *
 * It was a card per currency, ~210px each (icon tile, a title with a badge,
 * an "Expires:" line, a "days remaining" line, a thresholds strip, an
 * "Auto-update enabled" badge), so a pilot's ten documents were five screens
 * of scrolling to answer one question: what runs out next. As rows they fit
 * one phone screen. The thresholds, notes and the auto-update switch are
 * settings OF the currency, not facts about it — they live in the editor a
 * tap away.
 */

import { describesMoreThanCode } from "@/lib/utils/string"
import { memo } from "react"
import type { CurrencyWithStatus, CurrencyStatus } from "@/types/entities/roster.types"
import { SwipeableCard, type SwipeAction } from "@/components/swipeable-card"
import { ShieldAlert, ShieldCheck, ShieldX, Trash2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatYMDMedium as formatDate } from "@/lib/utils/date"
// Shared with the dashboard's currency card, so the two read alike.
import { daysFigure } from "@/lib/utils/dashboard/currency-summary"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/**
 * The icon carries the state on every row — never colour alone — and only a
 * FLAGGED row is lit, icon and figure (the dark cockpit): ten green shields
 * down a list with nothing wrong in it left the amber one little to stand out
 * against.
 */
const STATUS: Record<CurrencyStatus, { icon: typeof ShieldCheck; text: string; label: string }> = {
  valid: { icon: ShieldCheck, text: "text-muted-foreground", label: "Valid" },
  warning: { icon: ShieldAlert, text: "text-status-warning", label: "Expiring Soon" },
  critical: { icon: ShieldAlert, text: "text-status-critical", label: "Critical" },
  expired: { icon: ShieldX, text: "text-status-error", label: "Expired" },
}

interface CurrencyCardProps {
  currency: CurrencyWithStatus
  /** Shown in the detail panel beside the list. */
  selected?: boolean
  onEdit?: (currency: CurrencyWithStatus) => void
  onDelete?: (currency: CurrencyWithStatus) => void
}

export const CurrencyCard = memo(function CurrencyCard({ currency, selected = false, onEdit, onDelete }: CurrencyCardProps) {
  const status = STATUS[currency.status]
  const Icon = status.icon
  const flagged = currency.status !== "valid"

  // A tap opens the editor, so the swipe panel carries only what a tap cannot.
  const actions: SwipeAction[] = onDelete
    ? [
        {
          icon: <Trash2 className="h-5 w-5" />,
          ariaLabel: "Delete",
          variant: "destructive",
          onClick: () => onDelete(currency),
        },
      ]
    : []

  // The code earns its place only when it says something the name does not:
  // "Passport / PASSPORT" and "CRM / CRM" were the same word twice down half
  // the list, while "Dangerous Goods / DG" is a second fact.
  const showCode = currency.code !== "CUSTOM" && describesMoreThanCode(currency.description, currency.code)
  const subtitle = [showCode ? currency.code : null, currency.documentNumber]
    .filter(Boolean)
    .join(" · ")

  return (
    <SwipeableCard
      id={`currency-${currency.id}`}
      variant="row"
      separated
      actions={actions}
      onClick={onEdit ? () => onEdit(currency) : undefined}
      openLabel={`Open ${currency.description}`}
    >
      <div
        className={cn(
          "flex items-center gap-3 px-4 py-2 transition-colors",
          onEdit && "cursor-pointer press-tint",
          selected && SELECTED_ROW
        )}
        aria-label={`${currency.description}, ${status.label}, ${daysFigure(currency.daysRemaining)}, expires ${formatDate(currency.expiryDate)}`}
      >
        <Icon className={cn("h-5 w-5 shrink-0", status.text)} aria-hidden />
        <div className="min-w-0 flex-1">
          {/* Two lines before it is cut: the name is what the row is about. */}
          <p className="line-clamp-2 text-[15px] font-medium leading-snug text-foreground">
            {currency.description}
          </p>
          {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p
            className={cn(
              "text-[15px] font-semibold leading-snug tabular-nums",
              flagged ? status.text : "text-foreground"
            )}
          >
            {daysFigure(currency.daysRemaining)}
          </p>
          <p className="text-xs tabular-nums text-muted-foreground">{formatDate(currency.expiryDate)}</p>
        </div>
      </div>
    </SwipeableCard>
  )
})
