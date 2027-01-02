"use client"

import { CODE_INPUT_PROPS } from "@/lib/utils/input-props"
import { useId, useRef } from "react"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { ChevronDown, ChevronsUpDown, Plus } from "lucide-react"
import { ChoicePicker, type MenuOption } from "@/components/ui/option-menu"
import { SwipeableCard } from "@/components/swipeable-card"
import { cn } from "@/lib/utils"
import { SELECTED_ROW } from "@/lib/utils/selected-row"

/** Shared label block: main label + optional small muted description. */
function RowLabel({
  label,
  description,
  required,
  disabled,
  wraps = false,
}: {
  label: string
  description?: string
  /** On a very narrow screen the LABEL gives way: its value is a word, not an input. */
  wraps?: boolean
  required?: boolean
  disabled?: boolean
}) {
  // A bare label is a word or two and keeps its line; the INPUT beside it
  // gives way (`min-w-0` on the inputs). As a flex-1 block it was the label
  // that shrank, so "Licence Number" broke over two lines beside an input
  // claiming its full intrinsic width. A label with a description still
  // wraps — that sentence is what is meant to give.
  return (
    <div className={cn("mr-4", description ? "min-w-0 flex-1" : cn("shrink-0 whitespace-nowrap", wraps && "max-[350px]:min-w-0 max-[350px]:shrink max-[350px]:whitespace-normal"))}>
      <span className={disabled ? "text-muted-foreground" : "text-foreground"}>
        {label}
        {required && <span className="text-destructive ml-0.5">*</span>}
      </span>
      {description && (
        <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
      )}
    </div>
  )
}

/**
 * A row displaying a label and value, optionally editable via an inline input.
 * Used across detail panels (aircraft, crew, flight) and new-entity forms.
 *
 * When editable, the row is swipeable to reveal a "Clear" action (set
 * `swipeToClear={false}` to opt out — e.g. for fields that must stay filled).
 */
export function SettingsRow({
  label,
  description,
  value,
  onChange,
  onBlur,
  placeholder,
  type = "text",
  inputMode,
  readOnly = false,
  required = false,
  uppercase = false,
  swipeToClear = true,
  maxLength,
}: {
  label: string
  /** Optional small muted line under the label. */
  description?: string
  value: string
  onChange?: (value: string) => void
  /** When the field is left — for a value committed once rather than per keystroke. */
  onBlur?: () => void
  placeholder?: string
  type?: string
  inputMode?: "text" | "decimal" | "numeric"
  readOnly?: boolean
  required?: boolean
  uppercase?: boolean
  swipeToClear?: boolean
  /** A short code ("TR"): the input is sized to it, so the label and its
   *  description keep the row's width instead of a text field's ~200px. */
  maxLength?: number
}) {
  const editable = !readOnly && !!onChange
  const wrapped = editable && swipeToClear
  const inputRef = useRef<HTMLInputElement>(null)

  const inner = (
    <div
      className={cn(
        "flex items-center justify-between px-4 py-4",
        !wrapped && "row-divider"
      )}
    >
      <RowLabel label={label} description={description} required={required} />
      {readOnly ? (
        <span className={value ? "text-foreground" : "text-muted-foreground"}>{value || "—"}</span>
      ) : (
        <Input
          ref={wrapped ? inputRef : undefined}
          type={type}
          inputMode={inputMode}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          // The row's label is a sibling span, so the input needs its own name
          // (the Switch and Select rows below say the same thing).
          aria-label={label}
          aria-required={required || undefined}
          maxLength={maxLength}
          // …and never narrower than its own placeholder ("None" was cut to "NON").
          style={maxLength ? { width: `${Math.max(maxLength + 2, (placeholder?.length ?? 0) + 1)}ch` } : undefined}
          {...(uppercase ? CODE_INPUT_PROPS : null)}
          className={cn(
            // Blend the input into the row: no box/shadow/border, and keep the
            // same font size as the read-only value (override the base md:text-sm).
            "text-right text-ellipsis border-0 bg-transparent dark:bg-transparent shadow-none rounded-none h-auto p-0 w-auto min-w-0 max-w-[200px] md:text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-0",
            uppercase && "uppercase placeholder:normal-case",
            // Free text takes the row left of its label: capped at 200px, a
            // long name was cut with half the row empty.
            !maxLength && !description && inputMode === undefined && "flex-1 max-w-none",
            // A count is a few digits; reserving a text field's width for it
            // is what broke its label over three lines.
            (inputMode === "numeric" || inputMode === "decimal") && "max-w-[6rem]"
          )}
        />
      )}
    </div>
  )

  if (!wrapped) return inner

  return (
    <SwipeableCard
      variant="row"
      separated
      onClick={() => inputRef.current?.focus()}
      actions={[
        { label: "Clear", variant: "destructive", onClick: () => onChange?.("") },
      ]}
    >
      {inner}
    </SwipeableCard>
  )
}

/**
 * A row displaying a label and a boolean toggle switch.
 */
export function ToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
  readOnly = false,
  disabled = false,
}: {
  label: string
  /** Optional small muted line under the label. */
  description?: string
  checked: boolean
  onCheckedChange?: (checked: boolean) => void
  readOnly?: boolean
  disabled?: boolean
}) {
  const id = useId()
  const inert = readOnly || disabled
  // The ROW is the control, as a native settings row is: a <label> for the
  // switch, so a tap anywhere on it toggles. Only the 32×18 switch used to
  // take the tap, well under the 36px a thumb needs.
  return (
    <label
      htmlFor={id}
      className={cn(
        // The switch is 28px where a line of text is 24: the same 58px row either way.
        "flex items-center justify-between gap-3 px-4 py-3.5 row-divider",
        !inert && "cursor-pointer press-tint",
      )}
    >
      <RowLabel label={label} description={description} disabled={disabled} />
      <Switch
        id={id}
        aria-label={label}
        checked={checked}
        onCheckedChange={readOnly ? undefined : onCheckedChange}
        disabled={inert}
      />
    </label>
  )
}

/**
 * A row displaying a label and a choice — the app's own picker.
 *
 * The whole row is the control (`ChoicePicker`), and it opens the app's menu
 * (`OptionMenu`) hung off the row's trailing edge. It used to lay a native
 * `<select>` over the row, which opened a different control on every platform
 * — the wheel on iOS, a sheet on Android, a plain list on a desktop — and like
 * nothing else in the app.
 */
export function SelectRow<T extends string>({
  label,
  description,
  value,
  onValueChange,
  options,
  disabled = false,
}: {
  label: string
  /** Optional small muted line under the label. */
  description?: string
  value: T
  onValueChange: (value: T) => void
  options: Array<MenuOption<T>>
  disabled?: boolean
}) {
  const selected = options.find((o) => o.value === value)
  return (
    <ChoicePicker
      label={label}
      value={value}
      options={options}
      onValueChange={onValueChange}
      disabled={disabled}
      className="row-divider relative flex w-full items-center justify-between px-4 py-4 text-left outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 disabled:cursor-default"
    >
      <RowLabel label={label} description={description} disabled={disabled} wraps />
      <span className={cn("flex min-w-0 shrink items-center gap-1 text-muted-foreground max-[350px]:max-w-[60%] max-[350px]:shrink-0", description && "max-w-[55%]")}>
        {/* What is chosen is a VALUE, in ink, as what is typed is; only a hint is quiet. */}
        <span className={cn("truncate", !disabled && selected?.label && "text-foreground")}>{selected?.label || "Select"}</span>
        <ChevronsUpDown className="h-4 w-4 shrink-0" aria-hidden />
      </span>
    </ChoicePicker>
  )
}

/** How a fact stands against its limit: `near` is attention, `over` past it. */
export type RowTone = "over" | "near"
const TONE_INK: Record<RowTone, string> = { over: "text-status-error", near: "text-status-warning" }

/**
 * A fact: in ink, as a value that was entered is. Muted is for a hint, and for
 * one not known ("—"). `sub` is what it is read against, under it.
 */
export function ReadOnlyRow({ label, value, sub, tone }: { label: string; value?: string | null; sub?: string; tone?: RowTone | null }) {
  return (
    <div className={cn("flex min-h-14 items-center justify-between gap-3 px-4 row-divider", sub ? "py-2.5" : "py-4")}>
      <span className="shrink-0 text-foreground">{label}</span>
      <span className="min-w-0 text-right tabular-nums">
        <span className={cn(sub && "block", tone ? cn("font-medium", TONE_INK[tone]) : value ? "text-foreground" : "text-muted-foreground")}>{value || "—"}</span>
        {sub && <span className={cn("block text-xs", tone ? TONE_INK[tone] : "text-muted-foreground")}>{sub}</span>}
      </span>
    </div>
  )
}

/** One more of what a section lists: its last row, the whole of it the button. */
export function AddRow({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="row-divider flex min-h-14 w-full items-center justify-center gap-1.5 px-4 text-[15px] font-medium text-primary outline-none in-data-sealed:hidden disabled:opacity-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
      <Plus className="h-4 w-4 shrink-0" aria-hidden />
      {label}
    </button>
  )
}

/** The rest of a section, behind one row: rows most entries have no use for. `held` names what is in there. */
export function FoldRow({ label, held, open, onToggle }: { label: string; held?: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="row-divider flex w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        {held && !open && <span className="truncate text-xs tabular-nums text-muted-foreground">{held}</span>}
      </span>
      <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  )
}

/**
 * A destination in a menu, as the Claude app's settings draw one: the icon in
 * ink, the name, and at the end what it is SET to. No chevron: every row of a
 * menu opens. `active` is the one the panel beside a tablet's list is showing.
 */
export function MenuRow({
  icon,
  label,
  value,
  description,
  descriptionTone,
  end,
  active = false,
  destructive = false,
  disabled,
  onClick,
}: MenuRowFace & { active?: boolean; destructive?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-current={active || undefined} disabled={disabled} onClick={onClick} className={cn(MENU_ROW, active ? SELECTED_ROW : "hover:bg-secondary/50", destructive && "text-destructive")}>
      <MenuRowFace icon={icon} label={label} value={value} description={description} descriptionTone={descriptionTone} end={end} />
    </button>
  )
}

/** A menu row's own box, for a control that is not a plain button (`ChoicePicker`). */
export const MENU_ROW = "row-divider flex min-h-[58px] w-full items-center gap-2.5 px-3.5 py-2 text-left transition-colors last:min-h-14 disabled:opacity-50"

interface MenuRowFace {
  icon: React.ReactNode
  label: string
  value?: React.ReactNode
  description?: string
  descriptionTone?: "warning"
  /** In the value's place: a spinner, a figure. */
  end?: React.ReactNode
}

export function MenuRowFace({ icon, label, value, description, descriptionTone, end }: MenuRowFace) {
  return (
    <>
      <span className="flex h-6 w-[22px] shrink-0 items-center justify-center [&_svg]:size-[22px] [&_svg]:stroke-[1.75]" aria-hidden>
        {icon}
      </span>
      {/* The name is never cut for its value; a line under it takes the row. */}
      <span className={description ? "min-w-0 grow" : "shrink-0 whitespace-nowrap"}>
        <span className="block truncate">{label}</span>
        {description && <span className={cn("block truncate text-xs", descriptionTone === "warning" ? "text-status-warning" : "text-muted-foreground")}>{description}</span>}
      </span>
      {end ?? (value ? <span className="ml-auto min-w-0 truncate pl-3 text-right text-[15px] tabular-nums text-muted-foreground">{value}</span> : null)}
    </>
  )
}

/** A row that says something, with what can be done about it at its end. */
export function ValueRow({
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
    <div className="flex items-center justify-between gap-3 px-4 py-4 row-divider">
      <span className="flex min-w-0 flex-col">
        <span className="text-foreground">{label}</span>
        {description && <span className="text-xs text-muted-foreground">{description}</span>}
      </span>
      {action ?? <span className={cn("shrink-0", value ? "text-foreground" : "text-muted-foreground")}>{value || "—"}</span>}
    </div>
  )
}
