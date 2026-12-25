import { useEffect, useRef, type RefObject } from "react"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"

/**
 * Beside its list (a tablet, a desktop) a page opens on the row most likely
 * wanted, not on half a screen of "Select a …" — as the logbook, Notes and
 * Settings do. Once per visit, never over a pick, and never again once one is
 * closed or deleted. Not explicit, so a phone gets no overlay it did not ask
 * for. `id` is null until the list has it, and in a picker.
 */
export function useOpenBeside(id: string | null | undefined, hiddenRef?: RefObject<boolean>) {
  const { selectedId, setSelectedId } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const done = useRef(false)
  useEffect(() => {
    if (selectedId) done.current = true
    if (done.current || !isDesktop || !id || hiddenRef?.current) return
    done.current = true
    setSelectedId(id, { explicit: false })
  }, [id, selectedId, isDesktop, hiddenRef, setSelectedId])
}
