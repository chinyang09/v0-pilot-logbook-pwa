"use client"

import { useEffect } from "react"
import type { Table } from "dexie"
import useSWR, { mutate } from "swr"
import { useAuth } from "@/components/providers/auth-provider"
import { userDb } from "@/lib/db/user-db"
import { LOST_COLLECTIONS, lostValues, type ConflictRow, type LostValue as Lost } from "@/lib/sync/lost-values"
import { CONFLICT_EVENT } from "@/lib/sync/sync-service"
import { askServer } from "@/lib/utils/ask-server"

const KEY = "sync-conflicts"
const NONE: ConflictRow[] = []

/** With the record as it stands, to name it by. */
export type LostValue = Lost & { record: Record<string, unknown> }
const NO_VALUES: LostValue[] = []

async function fetcher(): Promise<ConflictRow[]> {
  const res = await askServer("/api/sync/conflicts")
  if (!res.ok) throw new Error(`conflicts: ${res.status}`)
  return ((await res.json()) as { conflicts: ConflictRow[] }).conflicts
}

/** Say these have been dealt with; or, with `settled` false, that they have not. */
export async function settleLost(ids: readonly string[], settled = true): Promise<void> {
  const res = await askServer("/api/sync/conflicts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, settled }) })
  if (!res.ok) throw new Error(`conflicts: ${res.status}`)
  await mutate(KEY, fetcher())
}

/** Asked once a launch, twice a day while the app stays open, and when this device's own push meets a conflict. */
function useConflictRows(): ConflictRow[] {
  const { user } = useAuth()
  const { data } = useSWR<ConflictRow[]>(user ? KEY : null, fetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    shouldRetryOnError: false,
    dedupingInterval: 10 * 60_000,
    refreshInterval: 12 * 60 * 60_000,
  })
  useEffect(() => {
    const ask = () => void mutate(KEY, fetcher()).catch(() => {})
    window.addEventListener(CONFLICT_EVENT, ask)
    return () => window.removeEventListener(CONFLICT_EVENT, ask)
  }, [])
  return data ?? NONE
}

/** What one device typed and another's later edit replaced, still worth a look. Only the records named are read. */
export function useLostValues(): LostValue[] {
  const rows = useConflictRows()
  const { data } = useSWR<LostValue[]>(rows.length ? `idb:lost-values:${rows.length}:${rows[0].id}` : null, async () => {
    const held = new Map<string, Record<string, unknown>>()
    for (const c of LOST_COLLECTIONS) {
      const ids = [...new Set(rows.filter((r) => r.collection === c).map((r) => r.recordId))]
      for (const r of await (userDb[c] as unknown as Table<Record<string, unknown>, string>).bulkGet(ids)) if (r) held.set(`${c}:${r.id}`, r)
    }
    return lostValues(rows, (c, id) => held.get(`${c}:${id}`)).map((v) => ({ ...v, record: held.get(`${v.collection}:${v.recordId}`)! }))
  })
  return rows.length ? (data ?? NO_VALUES) : NO_VALUES
}
