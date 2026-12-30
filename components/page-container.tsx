"use client"

import { ReactNode, useCallback, useState, type RefCallback, type UIEvent } from "react"
import { usePathname } from "next/navigation"
import { useScrollRestoration } from "@/hooks/use-scroll-restoration"
import { cn } from "@/lib/utils"
import { ScrollIndicator } from "@/components/ui/scroll-indicator"
import { useCollapsingTitle } from "@/hooks/use-collapsing-title"
import { useFlatGround } from "@/lib/layout/flat-ground"
import { useKeepAlivePageKey } from "@/hooks/use-page-active"

interface PageContainerProps {
  children: ReactNode
  /** Optional inline header (used by mobile-only record/form pages) */
  header?: ReactNode
  className?: string
  /** Content to render on the right side, positioned relative to the viewport (e.g., FastScroll) */
  rightContent?: ReactNode
  /** Optional ref callback to access the main scroll container element */
  mainRef?: RefCallback<HTMLElement>
  /**
   * Optional override for the scroll-restoration key. Defaults to the route
   * pathname. Pass null to disable restoration for this page.
   */
  scrollRestoreKey?: string | null
  /**
   * The page's name, as a large title at the top of the main panel — the
   * same place a detail panel names what it shows. Pages reachable only from
   * the sidebar named themselves NOWHERE: on Account, Settings or Recently
   * Deleted no nav tab lights up either, so nothing on screen said where you
   * were. The logbook and the dashboard go without: their first row is
   * already their own (the floating search/calendar stack, the Legal/Summary
   * switch). Scrolled under the header it is carried ON the header, small
   * (`useCollapsingTitle`), so the page is never left unnamed.
   */
  title?: string
  /**
   * The sheet is a full-height flex column for a page laid out TO the height
   * (the Flight Deck): its content takes what the room leaves. With a title
   * the room is the panel plus the scroll at which the title docks — so
   * docked, the content fills the panel under the bar exactly, and undocked
   * its foot waits under the nav like any page's. Without one (the Flight
   * Deck since Dec 2026) the room is the panel. The content brings its own
   * bottom clearance.
   */
  fill?: boolean
  /** A menu or a form: its tiles stand on the band's colour, with no sheet (`lib/layout/flat-ground.ts`). */
  flat?: boolean
}

/**
 * Inside a kept-alive page the route is the page's own key, read from its
 * scope: `usePathname()` is a context every navigation changes, so a hidden
 * list page holding it re-rendered (and its scroll indicator with it) on every
 * tab switch the pilot made anywhere else. Anywhere else the route is read
 * once, at mount.
 */
export function PageContainer(props: PageContainerProps) {
  const pageKey = useKeepAlivePageKey()
  return pageKey ? <PageContainerAt {...props} mountPathname={pageKey} /> : <RoutedPageContainer {...props} />
}

function RoutedPageContainer(props: PageContainerProps) {
  const pathname = usePathname()
  // Freeze the pathname captured at mount as the default scroll key: a page
  // re-mounts on each navigation, so it captures its own route here.
  const [mountPathname] = useState(pathname)
  return <PageContainerAt {...props} mountPathname={mountPathname} />
}

function PageContainerAt({ children, header, className, rightContent, mainRef, scrollRestoreKey, title, fill, flat = false, mountPathname }: PageContainerProps & { mountPathname: string }) {
  useFlatGround("main", flat)

  // Remember/restore this page's scroll position across navigation (resets on PWA close).
  const restoreKey = scrollRestoreKey === undefined ? mountPathname : scrollRestoreKey
  const { ref: scrollRestoreRef, onScroll: onScrollSave } = useScrollRestoration(restoreKey)

  const { titleRef, spacerRef, onScroll: onScrollTitle } = useCollapsingTitle(mountPathname, title)
  const handleScroll = useCallback(
    (e: UIEvent<HTMLElement>) => {
      onScrollSave(e)
      onScrollTitle(e)
    },
    [onScrollSave, onScrollTitle]
  )

  // Compose the scroll-restoration ref with the optional external mainRef.
  const setMainRef = useCallback<RefCallback<HTMLElement>>(
    (node) => {
      scrollRestoreRef(node)
      mainRef?.(node)
    },
    [scrollRestoreRef, mainRef]
  )

  return (
    <div className="h-full relative flex flex-col">
      {header && <div className="absolute top-0 left-0 right-0 z-50">{header}</div>}

      <main
        ref={setMainRef}
        data-elastic
        onScroll={handleScroll}
        // scrollbar-hide: the native overlay indicator spans the scroller's
        // full box, i.e. from the screen edge over the status bar — the inset
        // ScrollIndicator below replaces it, running from under the action
        // buttons like a native scroll view's. overflow-x-hidden: a panel never
        // scrolls sideways, and nothing inside one may give it sideways play under
        // a thumb (glass edge margins once did, 14px on Discrepancies).
        className={cn("flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-hide", title && "chrome-ground", flat && "page-flat", className)}
      >
        <ScrollIndicator />
        {/* Spacers, not padding on the scroller. A scroll container's
            `padding-bottom` is historically dropped from its scrollable area in
            WebKit, which strands the last row under the nav pill; an in-flow
            element is always counted. The top one keeps the first row clear of
            the floating header + status bar, and content slides under both. */}
        {/* With a title, a page that overflows is given room for its title
            to reach the bar (`data-title-room`, header-title.tsx); a page
            whose content fits does not scroll at all (the owner, Dec 2026). */}
        {title ? (
          // The Claude app's page (the owner, Dec 2026): the large title sits
          // on the header band's colour, and the page is a SHEET under it
          // with rounded top corners — which rise into the bar's own corners
          // (`SheetCorners`) as the title flies up.
          <div data-title-room className="flex min-h-full flex-col">
            <div ref={spacerRef} className={header ? "h-chrome-top-sm" : "h-chrome-top"} />
            <h1 ref={titleRef} data-large-title className="truncate px-4 pb-3 pt-[3px] text-[1.8rem] font-bold leading-[1.2] tracking-tight">{title}</h1>
            {/* `fill`: a column at least the room tall, and taller with its
                content — the Flight Deck scrolls once its tiles reach the
                second screen, its timeline sticky inside this column. */}
            <div className={cn("page-sheet", fill && "flex flex-1 flex-col")}>
              {/* What slides on a tab switch: the sheet's content, never the
                  sheet itself (`page-tab-*` in globals.css). */}
              <div data-tab-slide className={fill ? "flex flex-1 flex-col" : undefined}>
                {children}
              </div>
              {!fill && <div className="h-chrome-bottom" />}
            </div>
          </div>
        ) : fill ? (
          // Laid out TO the height with no title (the Flight Deck): a column
          // the panel tall at least, its content taking what the bar leaves.
          // The content brings its own bottom clearance.
          <div className="flex min-h-full flex-col">
            <div ref={spacerRef} className={cn("flex-none", header ? "h-chrome-top-sm" : "h-chrome-top")} />
            <div className="flex flex-1 flex-col">{children}</div>
          </div>
        ) : (
          <>
            <div ref={spacerRef} className={header ? "h-chrome-top-sm" : "h-chrome-top"} />
            {children}
            <div className="h-chrome-bottom" />
          </>
        )}
      </main>

        {/* Right content (e.g., FastScroll) positioned relative to viewport, not scrolling content */}
        {rightContent && (
          <div
            className="absolute right-1 bottom-0 z-40 flex items-center pointer-events-none"
            // Below the floating header, status bar included — a bare top-16
            // started the rail underneath it once the app went edge to edge.
            style={{ top: header ? "var(--chrome-top-sm)" : "var(--chrome-top)" }}
          >
            <div className="pointer-events-auto">
              {rightContent}
            </div>
          </div>
        )}
    </div>
  )
}
