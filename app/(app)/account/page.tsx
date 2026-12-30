"use client"

/**
 * Account — MAIN / DETAIL, like Settings: the sections are a list here, and
 * each opens in the detail panel (beside the list on a tablet, the full-screen
 * overlay on a phone). It used to be one long scroll of four cards with two
 * accordions inside the first; what is behind each row now lives in
 * `components/account/account-sections.tsx`.
 *
 * Signing out is at the BOTTOM, under the sections, the way every
 * platform's account screen ends: "Sign out" for this device (neutral) and
 * "Sign out of all devices" for a lost one (red, on a countdown). There was no plain sign-out
 * at all — the only way off this device was to open Active sessions, find
 * your own row and swipe it for an unlabelled icon — and the all-devices one
 * sat ABOVE the sections, the first thing on the page being the most
 * destructive thing on it.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { Download, KeyRound, LogOut, MonitorSmartphone, UserRound } from "lucide-react"
import { MenuRow } from "@/components/ui/settings-row"
import { useAuth } from "@/components/providers/auth-provider"
import { PageContainer } from "@/components/page-container"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { useParentBack } from "@/hooks/use-parent-back"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { FormSection } from "@/components/ui/form-section"
import { AccountSection, deviceHasPasskey, type AccountSectionKey } from "@/components/account/account-sections"
import { confirmUnsyncedLoss, useAccountProfile, useAccountSessions } from "@/components/account/account-data"
import { getOrCreateDeviceId } from "@/lib/utils/device"
import { appAlert, appConfirm } from "@/lib/utils/app-alert"
import { cn } from "@/lib/utils"
import { askServer } from "@/lib/utils/ask-server"

const SECTION_KEYS: AccountSectionKey[] = ["profile", "passkeys", "sessions", "install"]

const noSubscribe = () => () => {}
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (window.navigator as unknown as { standalone?: boolean }).standalone === true

export default function AccountPage() {
  const { user, logout } = useAuth()
  const { profile, isLoading: profileLoading } = useAccountProfile()
  const { sessions, isLoading: sessionsLoading, failed: sessionsFailed } = useAccountSessions()
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const installed = useSyncExternalStore(noSubscribe, isStandalone, () => true)
  const [myDeviceId] = useState<string | null>(() =>
    typeof window !== "undefined" ? getOrCreateDeviceId() : null,
  )

  // Clear stale keep-alive page actions
  useRegisterMainActions(null, true)
  useParentBack("/account", "/settings")

  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false)

  const sections = SECTION_KEYS.filter((k) => k !== "install" || !installed)
  const selected = sections.find((k) => k === selectedId) ?? null

  useEffect(() => {
    if (selected) {
      setDetailContent(<AccountSection key={selected} section={selected} />)
    } else if (isDesktop) {
      // A tablet's panel shows the first section rather than a placeholder.
      // Programmatic (explicit: false), so it writes no history entry and
      // cannot pop the phone's overlay if the window narrows.
      setSelectedId("profile", { explicit: false })
    } else {
      setDetailContent(null)
    }
  }, [selected, isDesktop, setDetailContent, setSelectedId])

  const handleLogoutAll = useCallback(async () => {
    // This exists for a LOST device, so it has to actually reach the server.
    // The request's failure used to be swallowed and this device wiped anyway:
    // offline, the pilot was signed out here believing the lost phone was too,
    // while its session stayed perfectly valid.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      await appAlert({
        title: "You're Offline",
        message: "Signing out of all devices needs a connection. Try again once you're back online.",
      })
      return
    }
    // The label changes on the TAP: the push below can take seconds on a
    // phone, and a button that does nothing visible for that long reads as
    // broken.
    setIsLoggingOutAll(true)
    try {
      if (!(await confirmUnsyncedLoss())) return
      const res = await askServer("/api/account/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      }).catch(() => null)
      if (!res?.ok) {
        await appAlert({
          title: "Couldn't Sign Out Your Other Devices",
          message: "Nothing was changed. Check your connection and try again.",
        })
        return
      }
      // confirmUnsyncedLoss already pushed; the session is revoked now, so a
      // second pre-logout sync would only meet a 401.
      await logout({ skipSync: true })
    } finally {
      setIsLoggingOutAll(false)
    }
  }, [logout])

  const [isSigningOut, setIsSigningOut] = useState(false)
  const handleSignOut = useCallback(async () => {
    // Pushes first, while the session still works, and asks before throwing
    // anything unsynced away — then `logout` revokes this device's session.
    // "Signing out…" from the TAP, not after the push — that push can take
    // seconds on a phone, and a button that does nothing visible for that
    // long reads as a sign-out that did not work.
    setIsSigningOut(true)
    try {
      if (!(await confirmUnsyncedLoss())) return
      await logout({ skipSync: true })
    } catch (error) {
      console.error("[Account] sign out failed:", error)
      await appAlert({
        title: "Couldn't Sign Out",
        message: "Something went wrong. Check your connection and try again.",
      })
    } finally {
      setIsSigningOut(false)
    }
  }, [logout])

  const passkeyCount = profile?.passkeys.length ?? null
  const rows: Record<AccountSectionKey, { label: string; icon: typeof KeyRound; summary: string | null }> = {
    profile: { label: "Profile", icon: UserRound, summary: profile?.callsign || user?.callsign || "" },
    passkeys: {
      label: "Passkeys",
      icon: KeyRound,
      summary:
        passkeyCount == null
          ? profileLoading ? "" : "Unavailable"
          : `${passkeyCount} · ${deviceHasPasskey(profile?.passkeys, myDeviceId) ? "on this device" : "not on this device"}`,
    },
    sessions: {
      label: "Active Sessions",
      icon: MonitorSmartphone,
      // Never "0 signed in": this device is one of them, so an empty list is
      // a read that failed (offline, the server down), not a fact.
      summary: sessions.length > 0 ? `${sessions.length} signed in` : sessionsFailed && !sessionsLoading ? "Unavailable" : "",
    },
    install: { label: "Install App", icon: Download, summary: null },
  }

  return (
    <PageContainer flat title="Account">
      <div className="px-panel pt-3 space-y-6">
        <FormSection>
          {sections.map((key) => {
            const { label, icon: Icon, summary } = rows[key]
            return (
              <MenuRow key={key} icon={<Icon />} label={label} value={summary ?? undefined} active={isDesktop && selected === key} onClick={() => setSelectedId(key)} />
            )
          })}
        </FormSection>

        <FormSection>
          {/* Neutral: signing out of THIS device loses nothing (unsynced
              edits are pushed first, and asked about if they cannot be), so
              it does not share the red of the one action here with no way
              back. Rows of the menu, as the rest of the page (30 Dec 2026):
              a solid red bar was the loudest thing in the app. */}
          <MenuRow
            icon={<LogOut />}
            label={isSigningOut ? "Signing Out…" : "Sign Out"}
            disabled={isSigningOut || isLoggingOutAll}
            onClick={handleSignOut}
          />
          {/* Asked ONCE, Cancel first (design audit, the owner's call, Dec
              2026). It used to arm a 10-second countdown the same button
              cancelled — the one place in the app that asked you to wait out
              a timer. There is still no undo once it runs: every device has
              to sign in again, so the alert says so and starts on Cancel. */}
          <MenuRow
            destructive
            icon={<LogOut />}
            label={isLoggingOutAll ? "Signing Out…" : "Sign Out of All Devices"}
            disabled={isLoggingOutAll || isSigningOut}
            onClick={async () => {
              const confirmed = await appConfirm({
                title: "Sign Out of All Devices?",
                message: "Every device, this one included, will need to sign in again.",
                confirmLabel: "Sign Out",
                destructive: true,
              })
              if (confirmed) handleLogoutAll()
            }}
          />
        </FormSection>
      </div>
    </PageContainer>
  )
}
