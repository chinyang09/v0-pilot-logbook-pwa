"use client"

import type React from "react"
import { Suspense } from "react"
import { SidebarProvider } from "@/hooks/use-sidebar-context"
import { DetailPanelProvider } from "@/hooks/use-detail-panel"
import { PageActionsProvider } from "@/hooks/use-page-actions"
import { DashboardPeriodProvider } from "@/hooks/use-dashboard-period"
import { PreferencesProvider } from "@/components/providers/preferences-provider"
import { AppShell } from "@/components/desktop-layout"
import { KeepAlivePages } from "@/components/keep-alive-pages"
import { FirstSyncSplash } from "@/components/first-sync-splash"
import { UndoToastHost } from "@/components/undo-toast"
import { FeedbackOutbox } from "@/components/feedback-outbox"
import { StorageNotice } from "@/components/storage-notice"
import { CacheJanitor } from "@/components/cache-janitor"

function AppLayoutContent({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <KeepAlivePages>{children}</KeepAlivePages>
      <FirstSyncSplash />
      <UndoToastHost />
      <FeedbackOutbox />
      <StorageNotice />
      <CacheJanitor />
    </AppShell>
  )
}

/**
 * App layout — providers + responsive shell.
 *
 * SidebarProvider and DetailPanelProvider are always mounted so that
 * state (selected flight, sidebar open/closed) survives breakpoint
 * transitions. The shell itself uses CSS visibility classes (hidden md:flex,
 * md:hidden) to show/hide desktop vs mobile elements without destroying
 * the React tree.
 *
 * DashboardPeriodProvider lives at this level so the dashboard page can
 * register its period filter pills + range picker into the AppShell's top
 * action-button row (which renders outside the page subtree).
 */
export default function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <PreferencesProvider>
      <SidebarProvider defaultOpen={false}>
        <Suspense fallback={null}>
          <DetailPanelProvider>
            <PageActionsProvider>
              <DashboardPeriodProvider>
                <AppLayoutContent>{children}</AppLayoutContent>
              </DashboardPeriodProvider>
            </PageActionsProvider>
          </DetailPanelProvider>
        </Suspense>
      </SidebarProvider>
    </PreferencesProvider>
  )
}
