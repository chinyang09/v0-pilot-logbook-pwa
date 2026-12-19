"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft, ChevronLeft, PanelLeft } from "lucide-react"
import { HEADER_BUTTON, HeaderControl, HeaderIconButton } from "@/components/ui/header-controls"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { SyncBadge, describeSync, useSyncState } from "@/components/sync-status"
import { useDesktopPill, useIsDesktop } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { forgetDeckReturnUnless, goBackToDeck, OWN_BACK_PATHS, useDeckReturn } from "@/hooks/use-deck-return"
import { openOverlaySidebar, useHeaderBack, useHeaderSearch } from "@/lib/layout/header-chrome"

/**
 * The header's top-left button (`lib/layout/header-chrome.ts` says which):
 * ← while a search is typed in, a page's own Back, Back to Flight Deck, else
 * the DRAWER — which opens the sidebar and carries the sync state as a badge,
 * as the bottom bar's button did. From 720px it opens and closes the
 * tablet's sidebar beside the page (`TabletSidebar`). Where the retired top
 * nav sat in the header (`TOP_NAV`) its pill carried the drawer, and this
 * slot held only a Back.
 */
export function HeaderLeading() {
  const pathname = usePathname()
  const router = useRouter()
  const search = useHeaderSearch()
  const back = useHeaderBack()
  const deckTarget = useDeckReturn()
  const desktopPill = useDesktopPill()
  useEffect(() => forgetDeckReturnUnless(pathname), [pathname])

  if (search?.editing) {
    return (
      <HeaderIconButton ariaLabel="Close search" keepFocus onClick={search.close}>
        <ArrowLeft className="h-5 w-5" />
      </HeaderIconButton>
    )
  }
  if (back) {
    return (
      <HeaderIconButton ariaLabel={back.label} onClick={back.onBack}>
        <ChevronLeft className="h-5 w-5" />
      </HeaderIconButton>
    )
  }
  if (deckTarget && deckTarget === pathname && !OWN_BACK_PATHS.has(pathname)) {
    return (
      <HeaderIconButton ariaLabel="Back to Flight Deck" onClick={() => goBackToDeck(router)}>
        <ChevronLeft className="h-5 w-5" />
      </HeaderIconButton>
    )
  }
  if (desktopPill) return null
  return <DrawerButton />
}

function DrawerButton() {
  const { status, pending } = useSyncState()
  const state = describeSync(status, pending)
  // From 720px the sidebar stays beside the page and this toggles it.
  const tablet = useIsDesktop()
  const { isOpen } = useSidebar()
  const verb = tablet && isOpen ? "Close sidebar" : "Open sidebar"
  return (
    <HeaderControl>
      <Button
        variant="ghost"
        size="icon"
        aria-label={state === "Synced" ? verb : `${verb} · ${state}`}
        onClick={openOverlaySidebar}
        className={cn(HEADER_BUTTON, "relative w-11 [&_svg]:!size-5")}
      >
        <PanelLeft className="h-5 w-5" />
        {/* Inside the button: the surface clips its own box. */}
        <span className="pointer-events-none absolute right-2 top-2">
          <span className="relative block">
            <SyncBadge />
          </span>
        </span>
      </Button>
    </HeaderControl>
  )
}
