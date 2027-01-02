/**
 * The one "Deleted · Undo" message.
 *
 * Deleting is one tap with no confirmation, and Recently Deleted is the undo
 * (see "Destructive Actions" in `.claude/rules/swipe-rows.md`). That holds — but a holding area
 * nobody knows about is not much of an undo, and a row that simply vanished
 * gave no sign the tap had landed or where the thing went. This puts the same
 * undo where the thumb already is, for a few seconds; after that the row is
 * still in Recently Deleted for the rest of its 30 days.
 *
 * A module store read through `useSyncExternalStore`, like `menu-lock` and
 * `useDBReady`: a delete happens deep in a list card, the message renders in
 * the app shell, and nothing in between should re-render to carry it.
 */

import { haptic } from "./haptics"
import { useSyncExternalStore } from "react"

/** Long enough to read and reach; short enough not to sit over the list. */
export const UNDO_TOAST_MS = 5000

export interface UndoToast {
  /** Changes with every message, so a second delete restarts the toast. */
  key: number
  message: string
  /** Absent for a plain confirmation ("Report sent") — nothing to take back. */
  undo?: () => Promise<unknown> | unknown
  /** What the button says, where it is not Undo ("Save"). */
  label?: string
  /** What to say where it fails; the Bin's words without one. */
  failed?: string
}

let current: UndoToast | null = null
let timer: ReturnType<typeof setTimeout> | null = null
/** When the running timer ends (epoch ms), or, while PAUSED, how long it has left. */
let endsAt = 0
let pausedLeft: number | null = null
/** Holds on the timer — a finger on the toast, the app in the background. */
let holds = 0
let nextKey = 1
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

/** Show (or replace) the message. Only the latest delete is undoable here. */
export function showUndoToast(message: string, undo: UndoToast["undo"]) {
  // Every delete in the app ends here, so this is where it is felt.
  haptic("thud")
  current = { key: nextKey++, message, undo }
  startTimer(UNDO_TOAST_MS)
  emit()
}

/** The same toast offering something other than an Undo. */
export function showActionToast(message: string, label: string, run: NonNullable<UndoToast["undo"]>, failed: string) {
  haptic("tick")
  current = { key: nextKey++, message, undo: run, label, failed }
  startTimer(UNDO_TOAST_MS)
  emit()
}

function startTimer(ms: number) {
  if (timer) clearTimeout(timer)
  timer = null
  if (holds > 0) {
    // Held already (a new message under a resting finger): wait for the lift.
    pausedLeft = ms
    return
  }
  pausedLeft = null
  endsAt = Date.now() + ms
  timer = setTimeout(dismissUndoToast, ms)
}

/**
 * Hold the toast while a finger is on it or the app is in the background
 * (design audit, Dec 2026): the timer used to run on regardless, so it could
 * go while the pilot was reaching for Undo, or while the phone was locked.
 * A Material snackbar waits the same way. Counted, so the two holds overlap.
 */
export function holdUndoToast() {
  holds++
  if (!current || pausedLeft !== null || !timer) return
  clearTimeout(timer)
  timer = null
  pausedLeft = Math.max(0, endsAt - Date.now())
}
export function releaseUndoToast() {
  holds = Math.max(0, holds - 1)
  if (holds > 0 || !current || pausedLeft === null) return
  // At least a moment to read it again once it is let go.
  startTimer(Math.max(pausedLeft, 1500))
}

/**
 * The same toast with no Undo: a confirmation that something landed where it
 * cannot be seen from here (a report sent). Not a dialog — one that waits
 * for an OK puts a history entry on top of the page, and a Back then lands
 * on it.
 */
export function showToast(message: string) {
  haptic("tick")
  current = { key: nextKey++, message }
  startTimer(UNDO_TOAST_MS)
  emit()
}

export function dismissUndoToast() {
  if (timer) clearTimeout(timer)
  timer = null
  pausedLeft = null
  if (!current) return
  current = null
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useUndoToast(): UndoToast | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null
  )
}
