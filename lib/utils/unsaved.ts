/**
 * What is on screen and would go with a reload: a form with a Save of its own,
 * a signature drawn and not yet kept. A flight saves itself; these do not.
 *
 * The update banner sits over whatever is being filled in, and its Update
 * reloads the app, so it asks here first (Dec 2026).
 */
const held = new Map<number, string>()
let nextId = 1

/** Holds `what` ("Medical") as unsaved until the returned function is called. */
export function holdUnsaved(what: string): () => void {
  const id = nextId++
  held.set(id, what)
  return () => {
    held.delete(id)
  }
}

/** The first thing that would be lost, or null. */
export function unsavedNow(): string | null {
  return held.values().next().value ?? null
}
