import type { SignerRole } from "@/types/entities/flight.types"

/**
 * Who is about to sign a flight. It is the captain, but for a check or a
 * training sector: the pad opened on "Select who is signing…" with the captain
 * holding the phone, two taps before the first stroke (25 Dec 2026). A START,
 * named at the top of the pad and changed there; never the pilot whose logbook
 * it is while somebody else is aboard, whose own signature certifies nothing.
 */
export function likelySigner<T extends { role: SignerRole; self?: boolean }>(crew: readonly T[]): T | null {
  // A relief pilot certifies nothing either.
  const others = crew.filter((c) => !c.self && c.role !== "relief")
  return (
    others.find((c) => c.role === "pic") ??
    others.find((c) => c.role === "instructor") ??
    (others.length === 1 ? others[0] : crew.length === 1 ? crew[0] : null)
  )
}
