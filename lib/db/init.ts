/**
 * Opening the two databases, and clearing the user's.
 *
 * Apart from `lib/db/index.ts` on purpose: that file re-exports every store,
 * and the stores bring the briefing reader, the FDP rules and the flight
 * checks with them. What runs before anybody is signed in (the root layout's
 * auth provider, and so the sign-in page and a signer's page) imports from
 * here and from the one store it reads.
 */

import { userDb } from "./user-db"

/** Clear all user data (called on logout). */
export async function clearAllUserData(): Promise<void> {
  await userDb.clearAllUserData()
}

/**
 * Open the databases: true once the PILOT'S is open. Airports and aircraft are
 * another database, which can be fetched again: one that would not open kept the
 * whole logbook shut, and its sync with it ("Couldn't open your logbook", 2 Jan
 * 2027). It opens beside, and says for itself when it cannot.
 */
export async function initializeDB(): Promise<boolean> {
  const { initializeUserDB } = await import("./user-db")
  openReferenceDB ??= import("./reference-db").then((m) => m.keepReferenceDBOpen())

  return initializeUserDB()
}

let openReferenceDB: Promise<void> | null = null
