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

/** Open both databases. */
export async function initializeDB(): Promise<boolean> {
  const { initializeUserDB } = await import("./user-db")
  const { initializeReferenceDB } = await import("./reference-db")

  const [userReady, refReady] = await Promise.all([initializeUserDB(), initializeReferenceDB()])

  return userReady && refReady
}
