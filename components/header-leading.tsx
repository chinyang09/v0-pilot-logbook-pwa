"use client"

import { DrawerGlyph } from "@/components/ui/drawer-glyph"
import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ChevronLeft } from "lucide-react"
import { HEADER_BUTTON, HeaderControl, HeaderIconButton } from "@/components/ui/header-controls"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { SyncBadge, describeSync, useSyncState } from "@/components/sync-status"
import { useDesktopPill } from "@/hooks/use-is-desktop"
import { useSidebar } from "@/hooks/use-sidebar-context"
import { forgetDeckReturnUnless, goBackToDeck, OWN_BACK_PATHS, useDeckReturn } from "@/hooks/use-deck-return"
import { openOverlaySidebar, useHeaderBack, useHeaderSearch } from "@/lib/layout/header-chrome"

/**
 * The header's top-left button (`lib/layout/header-chrome.ts` says which):
 * ‹ while a search is typed in, a page's own Back, Back to Flight Deck, else
 * the DRAWER — which opens the sidebar and carries the sync state as a badge,
 * as the bottom bar's button did. From 720px it opens and closes the
 * tablet's sidebar beside the page (`TabletSidebar`) — but only while it
 * is CLOSED: open, the sidebar carries its own toggle at its top, right
 * beside this slot, and two drawer buttons side by side read as a mistake
 * (the owner, Dec 2026). So the open sidebar's toggle closes it, and the
 * drawer comes back here once it has gone — at every width, the phone's
 * overlay sidebar included. Where the retired top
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
  const { isOpen: sidebarOpen } = useSidebar()
  useEffect(() => forgetDeckReturnUnless(pathname), [pathname])

  if (search?.editing) {
    return (
      // The chevron, as every other Back in the app: a straight arrow here
      // was Material's back inside an iOS header (design audit, Dec 2026).
      <HeaderIconButton ariaLabel="Close search" keepFocus onClick={search.close}>
        <ChevronLeft className="h-5 w-5" />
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
  // The open sidebar's own toggle is the drawer button (see above) — on a
  // phone too, where the overlay sidebar's toggle sat just under this one
  // (design audit, Dec 2026).
  if (sidebarOpen) return null
  return <DrawerButton />
}

function DrawerButton() {
  const { status, pending } = useSyncState()
  const state = describeSync(status, pending)
  // From 720px this shows only while the sidebar is closed (`HeaderLeading`).
  const verb = "Open sidebar"
  return (
    <HeaderControl>
      <Button
        variant="ghost"
        size="icon"
        aria-label={state === "Synced" ? verb : `${verb} · ${state}`}
        onClick={openOverlaySidebar}
        className={cn(HEADER_BUTTON, "relative w-11 [&_svg]:!size-5")}
      >
        <DrawerGlyph className="h-5 w-5" />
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
