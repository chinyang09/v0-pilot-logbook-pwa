"use client"

import type React from "react"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { useCallback, useEffect, useMemo, useState } from "react"
import { usePersonnel } from "@/hooks/data/use-crew"
import { pickSelfCard } from "@/lib/utils/self-card"
import { seatOf, withLoggingPreferences, type Seat } from "@/lib/utils/roster/pilot-role"
import { usePreferences } from "@/components/providers/preferences-provider"
import { useAirlineCode } from "@/hooks/use-airline-code"
import { PageContainer } from "@/components/page-container"
import { useRegisterMainActions } from "@/hooks/use-page-actions"
import { ActionRow } from "@/components/ui/action-row"
import { FormSection } from "@/components/ui/form-section"
import { MenuRow, SettingsRow, ToggleRow, SelectRow } from "@/components/ui/settings-row"
import { DateRow } from "@/components/ui/date-row"
import { PageLoading } from "@/components/ui/page-loading"
import { NavBarEditor } from "@/components/sortable-nav-list"
import { normaliseNavTabs } from "@/lib/utils/nav-tabs"
import { AppearanceSettings } from "@/components/appearance-settings"
import { AutoFillSection } from "@/components/settings/auto-fill-section"
import { CompanyRulesSection } from "@/components/settings/company-rules-section"
import { useDetailPanel } from "@/hooks/use-detail-panel"
import { useIsDesktop } from "@/hooks/use-is-desktop"
import { Bell, Monitor, Clock, Plane, Palette, Navigation, ChevronRight, NotebookPen, HardDrive, Vibrate } from "lucide-react"
import { useAuth } from "@/components/providers/auth-provider"
import { describeSync, useSyncState } from "@/components/sync-status"
import { TAB_CONFIG } from "@/components/nav-tab-config"
import { DEFAULT_PALETTE_ID, PALETTE_PRESETS } from "@/lib/theme/palette"
import { checkTimesOf } from "@/lib/utils/roster/duty-times"
import { useDayKey } from "@/hooks/use-day-key"
import { utcDayOfKey } from "@/lib/utils/date"
import { HOME_CLOCK } from "@/lib/utils/home-clock"
import { NotificationsSection } from "@/components/settings/notifications-section"
import { StorageOfflineSection } from "@/components/settings/storage-offline-section"
import { pushState } from "@/lib/alerts/client"
import { useRouter } from "next/navigation"
import { setNextPageTransition } from "@/lib/layout/page-transition"
import { cn } from "@/lib/utils"
import { canVibrate, haptic, setHapticLevel, testHaptic, useHapticLevel, type HapticLevel } from "@/lib/utils/haptics"
import { LOGBOOK_AUTHORITIES, OFFERED_AUTHORITIES, TIME_CATEGORIES, categoryLabel, roleLabel, timeCategory, type LogbookAuthority } from "@/lib/utils/logbook-rules"
import type { DisplayPreferences, AutoFillPreferences } from "@/types/db/stores.types"

// ─── Data ────────────────────────────────────────────────────

type SectionKey = "appearance" | "logging" | "navigation" | "display" | "autofill" | "duty" | "notifications" | "storage"

interface SectionDef {
  key: SectionKey
  label: string
  icon: React.ComponentType<{ className?: string }>
}

const SECTIONS: SectionDef[] = [
  { key: "appearance", label: "Appearance", icon: Palette },
  { key: "logging", label: "Logging", icon: NotebookPen },
  { key: "navigation", label: "Navigation", icon: Navigation },
  { key: "display", label: "Display Options", icon: Monitor },
  { key: "autofill", label: "Auto-Fill Fields", icon: Clock },
  { key: "duty", label: "Company Rules", icon: Plane },
  { key: "notifications", label: "Notifications", icon: Bell },
  { key: "storage", label: "Storage & Offline", icon: HardDrive },
]

/** How it looks, how it logs, what the device keeps. */
const SECTION_GROUPS: SectionKey[][] = [["appearance", "navigation", "display"], ["logging", "autofill", "duty"], ["notifications", "storage"]]

// ─── Detail panel content for each section ──────────────────

/**
 * The seat and the PF convention — what every new and imported flight is
 * logged as. A USER setting: it syncs, and it is the pilot's own choice, never
 * a fixed rule (PICUS in particular is creditable only under an operator's
 * supervision method). Until it is set here, the "This is me" crew card's
 * values answer, which is where these lived before (`withLoggingPreferences`).
 */
function LoggingSection({ preferences, updateLogging }: {
  preferences: ReturnType<typeof usePreferences>["preferences"]
  updateLogging: ReturnType<typeof usePreferences>["updateLogging"]
}) {
  const { personnel } = usePersonnel()
  const self = pickSelfCard(personnel ?? [])
  const effective = withLoggingPreferences(self, preferences.logging)
  const seat = seatOf(effective)
  const pfRole = effective?.pfRole ?? "SIC"
  const pfRoleFrom = effective?.pfRoleFrom ?? ""
  const authority = preferences.logging.authority

  return (
    <ReadingPanel title="Logging">
      <FormSection>
        <SelectRow<LogbookAuthority>
          label="Logbook Rules"
          description={LOGBOOK_AUTHORITIES.find((a) => a.value === authority)?.description}
          value={authority}
          onValueChange={(v) => updateLogging({ authority: v })}
          options={OFFERED_AUTHORITIES.map((a) => ({ value: a.value, label: a.label }))}
        />
        <SelectRow<Seat | "unset">
          label="My Seat"
          value={seat ?? "unset"}
          onValueChange={(v) => v !== "unset" && updateLogging({ seat: v })}
          options={[
            ...(seat ? [] : [{ value: "unset" as const, label: "Not Set" }]),
            { value: "captain", label: "Captain" },
            { value: "first_officer", label: "First Officer" },
          ]}
        />
        {seat === "first_officer" && (
          <SelectRow<"SIC" | "PICUS">
            label="When Pilot Flying, Log As"
            description={pfRole === "PICUS" ? categoryLabel(timeCategory("picusTime"), authority).helper || undefined : undefined}
            value={pfRole}
            onValueChange={(v) => updateLogging({ pfRole: v })}
            options={[
              { value: "SIC", label: roleLabel("SIC", authority) },
              { value: "PICUS", label: roleLabel("PICUS", authority) },
            ]}
          />
        )}
        {seat === "first_officer" && pfRole === "PICUS" && (
          <DateRow
            label={`${roleLabel("PICUS", authority)} From`}
            description={`Earlier legs log as ${roleLabel("SIC", authority)}`}
            value={pfRoleFrom}
            // "" states "no date" outright, so a date left on the crew card
            // does not show through.
            onChange={(v) => updateLogging({ pfRoleFrom: v })}
            placeholder="Not Set"
            clearable
          />
        )}
        <AirlineRow value={preferences.logging.airline} onCommit={(airline) => updateLogging({ airline })} />
        <SelectRow<"pf" | "pm">
          label="New Flights Start As"
          value={preferences.logging.newFlightPilotFlying ? "pf" : "pm"}
          onValueChange={(v) => updateLogging({ newFlightPilotFlying: v === "pf" })}
          options={[
            { value: "pf", label: "Pilot Flying" },
            { value: "pm", label: "Pilot Monitoring" },
          ]}
        />
      </FormSection>
    </ReadingPanel>
  )
}

/**
 * The pilot's airline by IATA code. Held as a draft while typed and saved on
 * leaving the field — a synced setting written per keystroke would send "T"
 * and then "TR" to every device.
 */
function AirlineRow({ value, onCommit }: { value: string | null; onCommit: (airline: string | null) => void }) {
  // Unset, the row shows the airline the app is using anyway — the company on
  // the pilot's crew card — not another airline's code as an example (it read
  // "TR" to a pilot whose profile names another airline; Muse audit, Dec 2026).
  const inForce = useAirlineCode()
  const fromCard = value ? null : inForce
  const [draft, setDraft] = useState(value ?? "")
  const [seen, setSeen] = useState(value)
  // Follow the stored value when it changes underneath (another device).
  if (seen !== value) {
    setSeen(value)
    setDraft(value ?? "")
  }
  const code = draft.trim().toUpperCase()
  const valid = code === "" || /^[A-Z0-9]{2}$/.test(code)
  return (
    <SettingsRow
      label="Airline"
      description={
        !valid
          ? "Two characters, e.g. TR, 3K"
          : code
            ? undefined
            : fromCard
              ? "From your crew card"
              : undefined
      }
      value={draft}
      onChange={(v) => setDraft(v.toUpperCase().slice(0, 2))}
      onBlur={() => {
        if (valid && (code || null) !== value) onCommit(code || null)
      }}
      placeholder={fromCard ?? "None"}
      uppercase
      maxLength={2}
    />
  )
}

function NavigationSection({ preferences, updateNavigation }: {
  preferences: ReturnType<typeof usePreferences>["preferences"]
  updateNavigation: ReturnType<typeof usePreferences>["updateNavigation"]
}) {
  return (
    <ReadingPanel title="Navigation">
      <FormSection>
        <div className="p-3">
          <NavBarEditor
            // Normalised as the nav normalises it, so the preview is the bar.
            selectedTabs={normaliseNavTabs(preferences.navigation.bottomNavTabs)}
            onUpdate={updateNavigation}
          />
        </div>
      </FormSection>
    </ReadingPanel>
  )
}

function DisplaySection({ preferences, updateDisplay }: {
  preferences: ReturnType<typeof usePreferences>["preferences"]
  updateDisplay: ReturnType<typeof usePreferences>["updateDisplay"]
}) {
  const display = preferences.display
  return (
    <ReadingPanel title="Display Options">

      <FormSection>
        {/* The app's two clocks (`home-clock.ts`): never the phone's own, which is wherever it last landed. */}
        <SelectRow<"utc" | "home">
          label="Time Zone"
          value={display.useZuluTime ? "utc" : "home"}
          onValueChange={(value) => updateDisplay({ useZuluTime: value === "utc" })}
          options={[
            { value: "utc", label: "UTC (Zulu)" },
            { value: "home", label: `Home Base (${HOME_CLOCK})` },
          ]}
        />
        {/* Two questions, one row each: how a TIME OF DAY is written and how
            a DURATION is. The stored settings split them differently —
            `timeFormat` holds both the 12-hour clock and padded durations,
            `clockSeparator` the colon — and as "Time Format" / "Clock Times"
            rows each changed a mix of the two. A 12-hour clock has no padded
            durations in that model, so Durations reads 2:30 under it. */}
        <SelectRow<"colon" | "none" | "12h">
          label="Clock"
          value={display.timeFormat === "12h" ? "12h" : display.clockSeparator}
          description={display.timeFormat === "12h" && display.useZuluTime ? "UTC stays 24-hour" : undefined}
          onValueChange={(value) =>
            updateDisplay(
              value === "12h"
                ? { timeFormat: "12h" }
                : { clockSeparator: value, ...(display.timeFormat === "12h" ? { timeFormat: "24h" as const } : {}) },
            )
          }
          options={[
            { value: "colon", label: "24-Hour (14:30)" },
            { value: "none", label: "24-Hour (1430)" },
            { value: "12h", label: "12-Hour (2:30 PM)" },
          ]}
        />
        <SelectRow<"24h" | "24h-padded">
          label="Durations"
          description={display.timeFormat === "12h" ? "Set by the 12-hour clock" : undefined}
          value={display.timeFormat === "24h-padded" ? "24h-padded" : "24h"}
          disabled={display.timeFormat === "12h"}
          onValueChange={(value) => updateDisplay({ timeFormat: value })}
          options={[
            { value: "24h", label: "2:30" },
            { value: "24h-padded", label: "02:30" },
          ]}
        />
        <SelectRow<DisplayPreferences["airportIdentifier"]>
          label="Airport Identifier"
          value={preferences.display.airportIdentifier}
          onValueChange={(value) => updateDisplay({ airportIdentifier: value })}
          options={[
            { value: "icao", label: "ICAO (WSSS)" },
            { value: "iata", label: "IATA (SIN)" },
            { value: "both", label: "Both (WSSS/SIN)" },
          ]}
        />
        <SelectRow<DisplayPreferences["coordinateFormat"]>
          label="Coordinate Format"
          value={preferences.display.coordinateFormat}
          onValueChange={(value) => updateDisplay({ coordinateFormat: value })}
          options={[
            { value: "decimal", label: "Decimal (1.3521)" },
            { value: "dms", label: "DMS (1°21'8\"N)" },
          ]}
        />
        <SelectRow<DisplayPreferences["runwayLength"]>
          label="Runway Length"
          value={preferences.display.runwayLength ?? "ft"}
          onValueChange={(value) => updateDisplay({ runwayLength: value })}
          options={[
            { value: "ft", label: "Feet (10,499')" },
            { value: "m", label: "Metres (3,200m)" },
          ]}
        />
      </FormSection>
      <VibrationSection />
    </ReadingPanel>
  )
}

/** This device's own: how hard its motor has to be driven is not the account's to say (`lib/utils/haptics.ts`). */
function VibrationSection() {
  const level = useHapticLevel()
  const [tested, setTested] = useState(false)
  if (!canVibrate()) return null
  return (
    <FormSection title="On This Device">
      <SelectRow<HapticLevel>
        label="Vibration"
        value={level}
        onValueChange={(value) => {
          setHapticLevel(value)
          haptic("tick")
        }}
        options={[
          { value: "off", label: "Off" },
          { value: "light", label: "Light" },
          { value: "medium", label: "Medium" },
          { value: "strong", label: "Strong" },
        ]}
      />
      <div className="p-3">
        <ActionRow
          label="Test Vibration"
          icon={<Vibrate aria-hidden />}
          onClick={() => {
            testHaptic()
            setTested(true)
          }}
        />
        {tested && (
          <p className="px-1 pt-3 text-sm text-muted-foreground" role="status">
            One long, one short. Felt nothing? The phone is blocking it: on Silent, in Battery Saver, or with Media vibration off in its Vibration & haptics settings.
          </p>
        )}
      </div>
    </FormSection>
  )
}

// ─── Main page ──────────────────────────────────────────────

export default function SettingsPage() {
  const prefs = usePreferences()
  const { preferences, isLoading } = prefs
  const { selectedId, setSelectedId, setDetailContent } = useDetailPanel()
  const isDesktop = useIsDesktop()
  const router = useRouter()

  // Clear stale keep-alive page actions
  useRegisterMainActions(null, true)

  const { user } = useAuth()
  const sync = useSyncState()
  const { personnel } = usePersonnel()
  const airline = useAirlineCode()
  const today = utcDayOfKey(useDayKey())
  const name = pickSelfCard(personnel ?? [])?.name || user?.callsign || "Account"
  const [notifying, setNotifying] = useState(false)
  useEffect(() => {
    void pushState().then((s) => setNotifying(s === "on"), () => undefined)
  }, [selectedId])
  /** Under each section, what it is SET to — never what it is for (the owner, Dec 2026: helper words only where necessary). */
  const summary = useMemo<Record<SectionKey, string>>(() => {
    const { display, logging, autoFill, dutyTimeDefaults, navigation } = preferences
    const effective = withLoggingPreferences(pickSelfCard(personnel ?? []), logging)
    const seat = seatOf(effective)
    const mode = display.theme ?? "system"
    const times = checkTimesOf(dutyTimeDefaults)(today)
    const words = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ")
    return {
      appearance: words([mode[0].toUpperCase() + mode.slice(1), display.palette === "custom" ? "Custom" : PALETTE_PRESETS.find((p) => p.id === (display.palette ?? DEFAULT_PALETTE_ID))?.name]),
      logging: words([logging.authority, seat === "captain" ? "Captain" : seat === "first_officer" && "First Officer", airline]),
      navigation: `${normaliseNavTabs(navigation.bottomNavTabs).length} tabs`,
      display: words([display.useZuluTime ? "UTC" : HOME_CLOCK, display.timeFormat === "12h" && !display.useZuluTime ? "2:30 PM" : display.clockSeparator === "none" ? "1430" : "14:30", { icao: "ICAO", iata: "IATA", both: "ICAO / IATA" }[display.airportIdentifier]]),
      autofill: `${TIME_CATEGORIES.filter((c) => autoFill[c.autoFill]).length} of ${TIME_CATEGORIES.length} on`,
      duty: `${times.report} / ${times.debrief} min`,
      notifications: notifying ? `${dutyTimeDefaults.aircraftAlertMin} min before report` : "Off",
      storage: describeSync(sync.status, sync.pending),
    }
  }, [preferences, personnel, airline, today, notifying, sync.status, sync.pending])

  // Build detail content for a given section
  const renderSection = useCallback((key: SectionKey) => {
    const section = SECTIONS.find((s) => s.key === key)
    if (!section) return null
    switch (key) {
      case "appearance":
        return <AppearanceSettings />
      case "logging":
        return <LoggingSection preferences={preferences} updateLogging={prefs.updateLogging} />
      case "navigation":
        return <NavigationSection preferences={preferences} updateNavigation={prefs.updateNavigation} />
      case "display":
        return <DisplaySection preferences={preferences} updateDisplay={prefs.updateDisplay} />
      case "autofill":
        return <AutoFillSection />
      case "duty":
        return <CompanyRulesSection />
      case "notifications":
        return <NotificationsSection />
      case "storage":
        return <StorageOfflineSection />
      default:
        return null
    }
  }, [preferences, prefs])

  // Sync detail panel when selection or preferences change
  useEffect(() => {
    const sectionKey = (selectedId as SectionKey) || null
    if (sectionKey && SECTIONS.find((s) => s.key === sectionKey)) {
      setDetailContent(renderSection(sectionKey))
    } else if (!sectionKey && isDesktop) {
      // Auto-select first section on desktop so the panel isn't empty.
      // explicit:false — this is a programmatic default, so it must not write
      // ?selected= or mark the route explicitly selected; either would pop the
      // full-screen mobile overlay when the viewport shrinks below the split
      // breakpoint (iPad Split View / window resize).
      setSelectedId("appearance", { explicit: false })
    } else if (!sectionKey) {
      // Nothing chosen (a phone, where no panel shows beside the list): the
      // shell's own placeholder answers.
      setDetailContent(null)
    }
  }, [selectedId, isDesktop, renderSection, setDetailContent, setSelectedId])

  if (isLoading) {
    return (
      <PageContainer flat title="Settings">
        <PageLoading />
      </PageContainer>
    )
  }

  return (
    <PageContainer flat title="Settings">
      <div className="space-y-6 px-panel pt-3">
        {/* Account first, as iOS Settings opens with it and Material apps keep
            it in Settings: it lived only in the sidebar, so a pilot who looked
            here did not find it (design audit, Dec 2026). The same page. */}
        <FormSection>
          <button
            type="button"
            className="flex min-h-[72px] w-full items-center gap-3 px-3 text-left transition-colors hover:bg-secondary/50 active:bg-secondary/50"
            onClick={() => {
              setNextPageTransition("push")
              router.push("/account")
            }}
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-control text-[15px] font-semibold uppercase" aria-hidden>
              {name.charAt(0)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{name}</span>
              <span className="block truncate text-[15px] text-muted-foreground">Account{user?.callsign && user.callsign !== name ? ` · ${user.callsign}` : ""}</span>
            </span>
            <ChevronRight className="mr-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </FormSection>
        {SECTION_GROUPS.map((keys) => (
          <FormSection key={keys[0]}>
            {keys.map((key) => {
              const section = SECTIONS.find((s) => s.key === key)!
              const Icon = section.icon
              return (
                <MenuRow
                  key={key}
                  icon={<Icon />}
                  label={section.label}
                  value={summary[key]}
                  // The highlight says which section the panel BESIDE the list is
                  // showing. A phone has no such panel, so a lit row there pointed at nothing.
                  active={isDesktop && selectedId === key}
                  onClick={() => setSelectedId(key)}
                />
              )
            })}
          </FormSection>
        ))}
      </div>
    </PageContainer>
  )
}
