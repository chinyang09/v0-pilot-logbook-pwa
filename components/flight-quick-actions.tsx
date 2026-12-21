"use client";

import { Lock, Plane, PlaneLanding, PlaneTakeoff, Share, Unlock } from "lucide-react";
import { cn } from "@/lib/utils";

export type FlightQuickAction = "next-leg" | "return-trip" | "duplicate" | "share" | "lock";

/**
 * The flight card's extra actions — Next Leg / Return Trip / Repeat / Share
 * / Lock — and the button they are drawn on. They live in ONE place: the
 * press-and-hold context preview's action row (`flight-context-preview.tsx`).
 *
 * They used to cascade out of a `…` in the row's swipe panel as well, so the
 * same five actions had two menus and the card had four gestures. On iOS
 * (Mail, Messages) and in Material a swipe holds one to three DIRECT actions
 * and a long press holds everything else, so the cascade went (design audit,
 * the owner's call, Dec 2026): the swipe left is Delete only, the swipe right
 * is Briefing, and the hold is the one place for the rest.
 */
const ICON = "h-5 w-5";
/**
 * ONE WORD each, INSIDE the tile with its icon.
 *
 * The icons are AEROPLANES, distinguished by ATTITUDE — the reference set the
 * owner asked these to match. A plain plane repeated three times was tried and
 * rejected for exactly the obvious reason ("next leg", "return trip" and
 * "duplicate" are all flights, so three identical planes distinguish nothing),
 * and a relational set (an arrow, a two-way arrow, a stack) was tried instead.
 * The attitude answers both: they are unmistakably flights AND they differ.
 *
 *   next leg   nose UP, leaving      — the onward departure
 *   return     nose DOWN, coming back — the reverse leg
 *   repeat     LEVEL, unqualified     — another one like this
 *
 * "Copy" is deliberately not the word for that last one. It reads as putting
 * something on the clipboard, which is not what happens — a whole new flight
 * is created. "Repeat" says another INSTANCE.
 */
const ACTIONS: { id: FlightQuickAction; label: string; icon: React.ReactNode }[] = [
  { id: "next-leg", label: "Next", icon: <PlaneTakeoff className={ICON} /> },
  { id: "return-trip", label: "Return", icon: <PlaneLanding className={ICON} /> },
  { id: "duplicate", label: "Repeat", icon: <Plane className={ICON} /> },
  { id: "share", label: "Share", icon: <Share className={ICON} /> },
];

/**
 * ONE definition of an action button — the SWIPE PANEL's button, not a shape
 * of its own: the action surface at `BUTTON_WIDTH` (64), the icon over a
 * `text-xs` label, is what a swipe action looks like (`swipeable-card.tsx`).
 * These FLOAT over the list rather than sitting inside a row, so they take
 * the glass's translucent face and its shadow (`control-surface-float`).
 */
export const ACTION_TILE_PX = 64;
export const actionTileClass = cn(
  // The ACTION SURFACE (globals.css `.control-surface`): a circle on the
  // glass control face, the same thing a header control is. It was a
  // `bg-secondary` rounded square — the flight card's own surface — so in the
  // context preview the action row read as more card. `-float`: it floats
  // over the list, so the translucent glass face, not the painted stand-in.
  "control-surface control-surface-float flex flex-col items-center justify-center gap-0.5 rounded-full select-none"
);
export const ACTION_LABEL_CLASS = "text-xs font-medium leading-none";

/**
 * The one action set, drawn by the context preview
 * (`flight-context-preview.tsx`).
 */
export function QUICK_ACTION_ITEMS(
  locked: boolean
): { id: FlightQuickAction; label: string; icon: React.ReactNode }[] {
  return [
    ...ACTIONS,
    {
      id: "lock",
      label: locked ? "Unlock" : "Lock",
      icon: locked ? <Unlock className={ICON} /> : <Lock className={ICON} />,
    },
  ];
}
