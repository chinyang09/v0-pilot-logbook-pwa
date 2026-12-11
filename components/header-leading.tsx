"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft, ChevronLeft, PanelLeft } from "lucide-react"
import { GlassContainer } from "@/components/ui/glass-container"
import { GlassIconButton } from "@/components/ui/glass-icon-button"
import { Button } from "@/components/ui/button"
import { SyncBadge, describeSync, useSyncState } from "@/components/sync-status"
import { useDesktopPill } from "@/hooks/use-is-desktop"
import { forgetDeckReturnUnless, goBackToDeck, OWN_BACK_PATHS, useDeckReturn } from "@/hooks/use-deck-return"
import { openOverlaySidebar, useHeaderBack, useHeaderSearch } from "@/lib/layout/header-chrome"

/**
 * The header's top-left button (`lib/layout/header-chrome.ts` says which):
 * ← while a search is typed in, a page's own Back, Back to Flight Deck, else
 * the DRAWER — which opens the sidebar and carries the sync state as a badge,
 * as the bottom bar's button did. Where the nav pill sits in the header
 * (≥1120px) the pill carries the drawer, and this slot holds only a Back.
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
      <GlassIconButton ariaLabel="Close search" keepFocus onClick={search.close}>
        <ArrowLeft className="h-5 w-5" />
      </GlassIconButton>
    )
  }
  if (back) {
    return (
      <GlassIconButton ariaLabel={back.label} onClick={back.onBack}>
        <ChevronLeft className="h-5 w-5" />
      </GlassIconButton>
    )
  }
  if (deckTarget && deckTarget === pathname && !OWN_BACK_PATHS.has(pathname)) {
    return (
      <GlassIconButton ariaLabel="Back to Flight Deck" onClick={() => goBackToDeck(router)}>
        <ChevronLeft className="h-5 w-5" />
      </GlassIconButton>
    )
  }
  if (desktopPill) return null
  return <DrawerButton />
}

function DrawerButton() {
  const { status, pending } = useSyncState()
  const state = describeSync(status, pending)
  return (
    <GlassContainer cornerRadius={22} overBlur>
      <Button
        variant="ghost"
        size="icon"
        aria-label={state === "Synced" ? "Open sidebar" : `Open sidebar · ${state}`}
        onClick={openOverlaySidebar}
        className="relative h-11 w-11 rounded-full [&_svg]:!size-5"
      >
        <PanelLeft className="h-5 w-5" />
        {/* Inside the button: the glass clips its own box. */}
        <span className="pointer-events-none absolute right-2 top-2">
          <span className="relative block">
            <SyncBadge />
          </span>
        </span>
      </Button>
    </GlassContainer>
  )
}
