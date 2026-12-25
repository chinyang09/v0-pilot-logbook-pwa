"use client"

import * as React from "react"
import { useNotamRegister } from "@/hooks/data/use-briefings"
import { groupNotams, readByMs, type NotamGroup, type NotamView } from "@/lib/briefing/notams"
import type { Notam } from "@/lib/briefing/types"
import type { BriefingRecord } from "@/types/entities/briefing.types"

/** A briefing's NOTAMs as the register has them: grouped, each with its flag, and its re-issues folded. */
export function useNotamViews(record: BriefingRecord): { groups: NotamGroup[]; all: NotamView[]; of: (n: Notam) => NotamView } {
  const register = useNotamRegister()
  const items = record.data!.notams.items
  const readBy = readByMs(record)
  return React.useMemo(() => {
    const groups = groupNotams(items, register, record.id, readBy)
    const all = groups.flatMap((g) => [...g.flagged, ...g.fresh, ...g.known])
    const by = new Map(all.map((v) => [v.key, v]))
    return { groups, all, of: (n) => by.get(n.key) ?? { key: n.key, ids: [n.id], notam: n, status: "known" } }
  }, [items, register, record.id, readBy])
}
