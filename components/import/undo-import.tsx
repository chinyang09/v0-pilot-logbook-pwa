"use client"

/** The last import, taken back: from the dialog it finished in, and from the Import page for a fortnight (`lib/import-undo/`). */

import { useState } from "react"
import useSWR, { mutate } from "swr"
import { Undo2 } from "lucide-react"
import { MenuRow } from "@/components/ui/settings-row"
import { refreshAllData } from "@/hooks/data"
import { useDBReady } from "@/hooks/data/use-db"
import { getImportUndo, undoImport } from "@/lib/import-undo/store"
import { undoLine } from "@/lib/import-undo/plan"
import { appConfirm } from "@/lib/utils/app-alert"
import { formatDayAt } from "@/lib/utils/date"
import { showToast } from "@/lib/utils/undo-toast"

const KEY = "idb:import-undo"

export const refreshImportUndo = () => mutate(KEY)

/** Ask, and take it back. True once it is done. */
export async function askUndoImport(): Promise<boolean> {
  const undo = await getImportUndo()
  if (!undo) return false
  const yes = await appConfirm({
    title: "Undo this import?",
    message: `${undoLine(undo)}. What you changed since stays.`,
    confirmLabel: "Undo Import",
    destructive: true,
  })
  if (!yes) return false
  try {
    const done = await undoImport()
    await refreshAllData()
    showToast(done?.kept ? `Import undone · ${done.kept} changed since kept` : "Import undone")
    return true
  } catch (err) {
    console.error("[Import] Undo failed:", err)
    showToast("Couldn't undo the import. Try again.")
    return false
  }
}

export function UndoImportRow() {
  const { isReady } = useDBReady()
  const { data: undo } = useSWR(isReady ? KEY : null, () => getImportUndo())
  const [busy, setBusy] = useState(false)
  if (!undo) return null
  return (
    <MenuRow
      icon={<Undo2 />}
      label="Undo Last Import"
      description={busy ? "Putting it back…" : `${formatDayAt(undo.at)} · ${undoLine(undo)}`}
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void askUndoImport().finally(() => setBusy(false))
      }}
    />
  )
}
