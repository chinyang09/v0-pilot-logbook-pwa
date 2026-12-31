"use client"

import type React from "react"
import { Suspense } from "react"
import { SidebarProvider } from "@/hooks/use-sidebar-context"
import { DetailPanelProvider } from "@/hooks/use-detail-panel"
import { PageActionsProvider } from "@/hooks/use-page-actions"
import { DashboardPeriodProvider } from "@/hooks/use-dashboard-period"
import { PreferencesProvider } from "@/components/providers/preferences-provider"
import { SyncProvider } from "@/components/providers/sync-provider"
import { AppShell } from "@/components/desktop-layout"
import { KeepAlivePages } from "@/components/keep-alive-pages"
import { FirstSyncSplash } from "@/components/first-sync-splash"
import { UndoToastHost } from "@/components/undo-toast"
import { ElasticPull } from "@/components/elastic-pull"
import { FeedbackOutbox } from "@/components/feedback-outbox"
import { SignatureWatch } from "@/components/signing/signature-watch"
import { StorageNotice } from "@/components/storage-notice"
import { CacheJanitor } from "@/components/cache-janitor"
import { PushKeeper } from "@/components/push-keeper"
import { OCRModelsPreloader } from "@/components/ocr-models-preloader"
import { BlankFlightJanitor } from "@/components/blank-flight-janitor"
import { DocumentTitle } from "@/components/document-title"

function AppLayoutContent({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <KeepAlivePages>{children}</KeepAlivePages>
      <FirstSyncSplash />
      <UndoToastHost />
      <FeedbackOutbox />
      <SignatureWatch />
      <StorageNotice />
      <CacheJanitor />
      <OCRModelsPreloader />
      <PushKeeper />
      <BlankFlightJanitor />
      <ElasticPull />
      <DocumentTitle />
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
    // The sync engine lives with the signed-in app, not the root: the sign-in
    // page loaded it (and the logbook's stores with it) for a visitor with
    // nothing to sync (Muse audit, Dec 2026). It mounts as the app does after
    // a sign-in, and its unmount on leaving for the sign-in page stops the
    // triggers.
    <SyncProvider>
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
    </SyncProvider>
  )
}
