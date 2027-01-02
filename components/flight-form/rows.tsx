"use client";

/** The form's rows, and the bar over an entry that is closed. */

import type React from "react";
import { ChevronRight, ChevronsUpDown, User, Minus, Plus, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AdditionalCrew } from "@/lib/db";
import { SwipeableCard } from "@/components/swipeable-card";
import { cn } from "@/lib/utils";
import { ADDITIONAL_CREW_ROLES, additionalCrewRoleLabel } from "@/lib/utils/crew-complement";
import { ChoicePicker } from "@/components/ui/option-menu";

// Swipeable row — thin wrapper over the shared SwipeableCard primitive so the
// flight form gets the same growing/spring swipe-to-reveal used across the app.
export function SwipeableRow({
  children,
  onClear,
}: {
  children: React.ReactNode;
  /** Absent where there is nothing to clear: a plain row. */
  onClear?: () => void;
}) {
  if (!onClear) return <>{children}</>;
  return (
    <SwipeableCard
      variant="row"
      separated
      actions={[{ label: "Clear", onClick: onClear, variant: "destructive" }]}
    >
      {children}
    </SwipeableCard>
  );
}

export function SettingsRow({
  label,
  description,
  value,
  placeholder,
  onClick,
  showChevron = false,
  icon,
  children,
  rowRef,
}: {
  label: string;
  /** One short line under the label. */
  description?: string;
  value?: string;
  placeholder?: string;
  onClick?: () => void;
  showChevron?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  /** The row's own box, for a caller that measures against it. */
  rowRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={rowRef}
      className={`flex items-center justify-between py-4 px-4 row-divider ${
        onClick ? "cursor-pointer press-tint focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2" : ""
      }`}
      {...(onClick ? pressableRow(onClick, `${label}, ${value || placeholder || "not set"}`) : {})}
    >
      <span className="mr-4 shrink-0 text-foreground">
        {label}
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <div className="flex min-w-0 items-center gap-2">
        {children || (
          <span className={cn("min-w-0 text-right", value ? "text-foreground" : "text-muted-foreground")}>
            {value || placeholder || "—"}
          </span>
        )}
        {icon && <span className="shrink-0 text-muted-foreground">{icon}</span>}
        {showChevron && (
          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" />
        )}
      </div>
    </div>
  );
}

/**
 * An additional crew member, in the seat rows' structure: the ROLE on the
 * left, where a seat row has its label, and the NAME on the right with the
 * person icon and chevron a seat row's value has. Both are their own targets
 * — the role opens the role menu, the name the crew picker — so the row has
 * no tap of its own.
 */
export function AdditionalCrewRow({
  role,
  name,
  onRoleChange,
  onPickCrew,
}: {
  role: AdditionalCrew["role"];
  name?: string;
  onRoleChange: (role: AdditionalCrew["role"]) => void;
  onPickCrew: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-1 row-divider">
      <ChoicePicker
        label="Crew Role"
        value={role}
        options={ADDITIONAL_CREW_ROLES}
        onValueChange={onRoleChange}
        align="start"
        className="-ml-2 flex h-11 min-w-0 shrink-0 items-center gap-1 rounded-lg px-2 text-left text-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        {additionalCrewRoleLabel(role)}
        <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden />
      </ChoicePicker>
      <button
        type="button"
        onClick={onPickCrew}
        aria-label={`Crew member: ${name ?? "not set"}`}
        className="-mr-2 flex h-11 min-w-0 items-center justify-end gap-2 rounded-lg px-2 outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className={cn("truncate", name ? "text-foreground" : "text-muted-foreground")}>{name ?? "Select"}</span>
        <User className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" aria-hidden />
      </button>
    </div>
  );
}

/**
 * What a tap-to-edit row needs to be a CONTROL rather than a painted div: a
 * button role, a tab stop, Enter/Space, and a name read as "Out, 08:49". They
 * were bare `div onClick`s, so VoiceOver did not announce them and an iPad
 * keyboard could not reach Date, Aircraft, the airports, the crew or any of
 * the OOOI times.
 */
export function pressableRow(onActivate: () => void, name: string) {
  return {
    role: "button" as const,
    tabIndex: 0,
    "aria-label": name,
    onClick: onActivate,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onActivate();
      }
    },
  };
}

// Number row for counts
export function NumberRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between py-2.5 px-4 row-divider">
      <span className="text-foreground">{label}</span>
      <div className="flex items-center gap-3">
        {/* Icons, not "-" and "+" typed as text: a hyphen is a hairline next
            to a plus, so the two buttons looked unequal. 36px, a thumb's
            target in a row that is tapped repeatedly. */}
        <Button
          variant="outline"
          size="icon"
          aria-label={`Decrease ${label}`}
          className="h-9 w-9 control-surface-inset in-data-sealed:hidden"
          disabled={value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
        >
          <Minus className="h-4 w-4" />
        </Button>
        <span className="text-foreground w-6 text-center tabular-nums">{value}</span>
        <Button
          variant="outline"
          size="icon"
          aria-label={`Increase ${label}`}
          className="h-9 w-9 control-surface-inset in-data-sealed:hidden"
          onClick={() => onChange(value + 1)}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/**
 * What a closed entry says, over the rows it keeps from changing: a LOCKED
 * flight (the pilot's own lock) and a SIGNED one. The logbook card would not
 * open a locked flight, but every other way in did — the tablet's first
 * flight, the Flight Deck, the Summary, a note — and there it could be typed
 * and swiped over like any other; a signed one anywhere at all.
 */
export function SealBar({ locked, signedBy, onOpen }: { locked: boolean; signedBy?: string; onOpen: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-card-edge bg-card py-2 pl-4 pr-2" role="status">
      <Lock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-foreground">{locked ? "Locked" : signedBy ? `Signed by ${signedBy}` : "Signed"}</span>
      <Button variant="outline" size="sm" onClick={onOpen}>
        {locked ? "Unlock" : "Edit"}
      </Button>
    </div>
  );
}

/** Stops every way into the rows of a closed entry, and leaves them to be scrolled and read. */
const stopEvent = (e: React.SyntheticEvent) => {
  e.preventDefault();
  e.stopPropagation();
};
export const SEALED_PROPS = {
  className: "space-y-4 pointer-events-none",
  // What would change it is not drawn (`in-data-sealed:hidden`): + and −, Swap and Add Crew looked live on a signed flight.
  "data-sealed": "",
  "aria-disabled": true,
  onClickCapture: stopEvent,
  onBeforeInputCapture: stopEvent,
  onKeyDownCapture: (e: React.KeyboardEvent) => {
    // Tab and the scroll keys still move through it.
    if (!/^(Tab|Arrow|Page|Home|End|Escape)/.test(e.key)) stopEvent(e);
  },
} as const;
