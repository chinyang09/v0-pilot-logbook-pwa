"use client"

import { useMemo, useState } from "react"
import useSWR, { mutate } from "swr"
import { fetchSignRequests, isOut, knowOf, readSeen } from "@/lib/signing/client"
import type { SignRequest } from "@/lib/signing/types"
import type { FlightLog } from "@/types/entities/flight.types"
import { useFlights } from "./use-flights"

const KEY = "signatures"
const NONE: SignRequest[] = []

const fetcher = async () => {
  const requests = await fetchSignRequests()
  knowOf(requests)
  return requests
}

/** The list as just read, for every reader. Never a bare `mutate(KEY)`: that asks whichever reader mounted first, which may be one that only listens. */
export const putSignRequests = (requests: SignRequest[]) => mutate(KEY, requests, { revalidate: false })
export const refreshSignRequests = async () => {
  await putSignRequests(await fetcher())
}

/**
 * The links out for signature. Asked for only where it is wanted (`ask`: the
 * list they are sent from) or where this device knows of one: a pilot who has
 * never sent any costs no request.
 */
export function useSignRequests(ask = false): SignRequest[] {
  const [known] = useState(() => typeof window !== "undefined" && Object.keys(readSeen()).length > 0)
  // With no fetcher it listens: what another reader learns reaches it.
  const { data } = useSWR<SignRequest[]>(KEY, ask || known ? fetcher : null, { dedupingInterval: 30_000, revalidateOnFocus: false, shouldRetryOnError: false })
  return data ?? NONE
}

/** The newest link that still has any of these flights on it, unsigned. */
export function linkFor(requests: readonly SignRequest[], flightIds: readonly string[]): SignRequest | null {
  const ids = new Set(flightIds)
  const on = requests.filter((r) => r.state !== "cancelled" && r.state !== "signed" && r.flightIds.some((id) => ids.has(id) && !r.signedIds.includes(id)))
  return on.find(isOut) ?? on[0] ?? null
}

export interface SentBack {
  requestId: string
  flight: FlightLog
  by: string
  text: string
}

/** Flights a signer sent back that are neither signed nor touched since: what they asked for is still to do. */
export function useSentBack(): SentBack[] {
  const requests = useSignRequests()
  const { flights } = useFlights()
  return useMemo(() => {
    if (!requests.some((r) => r.notes.length)) return []
    const byId = new Map(flights.map((f) => [f.id, f]))
    const seen = new Set<string>()
    return requests.flatMap((r) =>
      r.notes.flatMap((n) => {
        const flight = byId.get(n.flightId)
        if (!flight || flight.signature || (flight.updatedAt ?? 0) > n.at || seen.has(n.flightId)) return []
        seen.add(n.flightId)
        return [{ requestId: r.id, flight, by: r.signer.name, text: n.text }]
      }),
    )
  }, [requests, flights])
}
