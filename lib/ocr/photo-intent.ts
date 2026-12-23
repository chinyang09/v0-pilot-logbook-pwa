/**
 * A photo asked for from OUTSIDE the flight form (the re-audit, 22 Dec 2026:
 * "make the photo the hero"): the installed app's Capture Times shortcut, a
 * Flight Deck card's "Log from Photo", and a photo SHARED into the installed
 * app from the camera or the gallery (Android, the manifest's `share_target`).
 *
 * The asker picks the flight and opens it; the form, once it is showing that
 * flight, takes the ask (`takePhotoIntent`): with a file it reads it at once,
 * without one it brings its "Read Times from Photo" row into view, lit — the
 * camera itself only opens inside a tap (iOS), so that tap is the pilot's.
 *
 * Module state, not React state: the ask is made on one page (the logbook,
 * the deck) and taken on another mount (the form), across a navigation. An
 * ask nobody takes within two minutes is dropped — a flight opened much later
 * must not start reading a photo the pilot has forgotten about.
 */

import type { ExtractedFlightData, OooiReadField, ReadRegion } from "./oooi-extractor"

export interface PhotoIntent {
  flightId: string
  /** The photo itself (shared into the app), or none: the pilot is to take one. */
  file: File | null
  /** Already read, on a flight it was not of: checked again on this one, not read again. */
  done?: ReadPhoto
  at: number
}

/** A photo and what was read from it, handed from one flight's form to another's. */
export interface ReadPhoto {
  file: File
  data: ExtractedFlightData
  regions: Partial<Record<OooiReadField, ReadRegion>>
}

const FRESH_MS = 2 * 60_000

let pending: PhotoIntent | null = null
const listeners = new Set<() => void>()

/** Ask for a photo on `flightId` — with the photo, when it came with the ask. */
export function askPhotoFor(flightId: string, file: File | null = null, now = Date.now(), done?: ReadPhoto): void {
  pending = { flightId, file, at: now, done }
  for (const l of listeners) l()
}

/** The ask for `flightId`, taken (so it is acted on once), or null. */
export function takePhotoIntent(flightId: string | null | undefined, now = Date.now()): PhotoIntent | null {
  if (!pending || !flightId) return null
  if (now - pending.at > FRESH_MS) {
    pending = null
    return null
  }
  if (pending.flightId !== flightId) return null
  const p = pending
  pending = null
  return p
}

/** Told when an ask is made (the form may already be showing its flight). */
export function onPhotoIntent(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/* ── A photo shared into the installed app ──────────────────────────────────
 * The service worker answers the share's POST (`/share-photo`, sw.js): it
 * puts the photo in this cache under `SHARED_PHOTO_KEY` and sends the app to
 * `/logbook?capture=shared`, which takes it from here. */

export const SHARED_PHOTO_CACHE = "oooi-share"
export const SHARED_PHOTO_KEY = "/__shared-photo"

/** The photo the share left, removed as it is read; null when there is none. */
export async function takeSharedPhoto(): Promise<File | null> {
  if (typeof caches === "undefined") return null
  try {
    const cache = await caches.open(SHARED_PHOTO_CACHE)
    const res = await cache.match(SHARED_PHOTO_KEY)
    if (!res) return null
    await cache.delete(SHARED_PHOTO_KEY)
    const blob = await res.blob()
    if (!blob.type.startsWith("image/")) return null
    let name = "shared-photo"
    try {
      name = decodeURIComponent(res.headers.get("X-File-Name") || name)
    } catch {
      // A name that does not decode: the default stands.
    }
    return new File([blob], name, { type: blob.type })
  } catch {
    return null
  }
}
