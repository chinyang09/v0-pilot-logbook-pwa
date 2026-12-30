"use client"

/**
 * The start of the detail panel's header beside a list: its Close, where the
 * page has nothing else to choose instead of it (`useDesktopDetailClose`),
 * then EXPAND — the record takes the whole width, and the same button brings
 * the list back (the owner, 27 Dec 2026). An iPad held upright gives a brief
 * or a flight half the screen; this gives it all of it.
 *
 * Only while a record is open: "Select a flight" has nothing to expand.
 */

import { useLayoutEffect, useRef } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { Maximize2, Minimize2, X } from "lucide-react"
import { HeaderIconButton } from "@/components/ui/header-controls"
import { NOTHING_TO_SELECT, useDetailContent, useDetailPanel } from "@/hooks/use-detail-panel"
import { useDesktopDetailCloseHandler } from "@/lib/layout/panel-mode"
import { PANEL_EASE_CSS, PANEL_MS } from "@/lib/motion"
import { slide } from "@/lib/layout/slide"

/** Whether the detail shows a record — `DetailPanelContent`'s own answer. */
function useDetailFilled(): boolean {
  const { selectedId } = useDetailPanel()
  const content = useDetailContent()
  const pathname = usePathname()
  const pickerFlight = useSearchParams().get("flightId")
  if (pathname?.includes("/logbook")) return !!selectedId
  const picker = pathname?.includes("/aircraft") || pathname?.includes("/airports") || pathname?.includes("/crew")
  return (!!content && content !== NOTHING_TO_SELECT) || !!(picker && pickerFlight)
}

export function DetailLeading({
  wide,
  onToggle,
  onFilledChange,
}: {
  wide: boolean
  onToggle: () => void
  /** A record came, or went (before paint). */
  onFilledChange: (filled: boolean) => void
}) {
  const close = useDesktopDetailCloseHandler()
  const filled = useDetailFilled()
  useLayoutEffect(() => {
    onFilledChange(filled)
  }, [filled, onFilledChange])
  return (
    <div data-header-actions className="flex items-center gap-2">
      {close && (
        <HeaderIconButton ariaLabel="Close" onClick={close}>
          <X className="h-5 w-5" />
        </HeaderIconButton>
      )}
      {filled && (
        <HeaderIconButton ariaLabel={wide ? "Show Both Panels" : "Expand"} onClick={onToggle}>
          {wide ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
        </HeaderIconButton>
      )}
    </div>
  )
}

/**
 * The move between the two: laid out at its new width at once, and slid from
 * where its left edge stood — the detail and its share of the header as one
 * (transform only, as the sidebar's push). Runs only when `wide` changed by
 * the button; a record or a page that comes or goes takes its place.
 */
export function useExpandSlide(areaRef: React.RefObject<HTMLElement | null>, wide: boolean) {
  const byTap = useRef(false)
  const was = useRef(wide)
  const running = useRef<Animation[]>([])
  useLayoutEffect(() => {
    if (was.current === wide) return
    was.current = wide
    const tapped = byTap.current
    byTap.current = false
    running.current.forEach((a) => a.cancel())
    running.current = []
    const area = areaRef.current
    const group = area?.querySelector<HTMLElement>(".split-group")
    const main = group?.querySelector<HTMLElement>(".split-main")
    const detail = group?.querySelector<HTMLElement>(".split-detail")
    if (!tapped || !area || !group || !main || !detail) return
    if (typeof detail.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const travel = main.offsetWidth + 1
    group.style.setProperty("--detail-slide", `${travel}px`)
    group.setAttribute("data-detail-sliding", "")
    const frames = [{ transform: `translateX(${wide ? travel : -travel}px)` }, { transform: "translateX(0)" }]
    const opts = { duration: PANEL_MS, easing: PANEL_EASE_CSS }
    const header = area.querySelector<HTMLElement>("[data-detail-region]")
    header?.setAttribute("data-sliding", "")
    const anims = [detail, header].filter((el) => el !== null).map((el) => slide(el, frames, opts))
    running.current = anims
    const end = () => {
      if (running.current !== anims) return
      running.current = []
      group.removeAttribute("data-detail-sliding")
      header?.removeAttribute("data-sliding")
      group.style.removeProperty("--detail-slide")
    }
    anims[0].onfinish = end
    anims[0].oncancel = end
  }, [wide, areaRef])
  return byTap
}
