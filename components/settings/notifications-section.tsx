"use client"

import { useEffect, useState } from "react"
import { BellRing } from "lucide-react"
import { usePreferences } from "@/components/providers/preferences-provider"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SelectRow, ToggleRow } from "@/components/ui/settings-row"
import { ALERT_LEADS_MIN } from "@/lib/alerts/inbound-alert"
import { forgetPush, pushState, sendTestPush, turnOnPush, type PushState } from "@/lib/alerts/client"
import { showToast } from "@/lib/utils/undo-toast"

const WHY_NOT: Partial<Record<PushState, string>> = {
  unsupported: "Not on this browser",
  install: "Add the app to the Home Screen first",
  blocked: "Blocked in this device's settings",
}

/**
 * Settings › Notifications: the aircraft not down in time for the report
 * (`lib/alerts/inbound-alert.ts`). On and off is this DEVICE's; how long before
 * the report is the pilot's.
 */
export function NotificationsSection() {
  const { preferences, updateDutyTimes } = usePreferences()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState<"on" | "off" | "test" | null>(null)
  const [problem, setProblem] = useState("")
  const lead = preferences.dutyTimeDefaults.aircraftAlertMin

  useEffect(() => {
    const read = () => void pushState().then(setState, () => setState("unsupported"))
    read()
    // Back from the device's own settings, where it may have been unblocked.
    document.addEventListener("visibilitychange", read)
    return () => document.removeEventListener("visibilitychange", read)
  }, [])

  const change = async (on: boolean) => {
    setBusy(on ? "on" : "off")
    setProblem("")
    if (on) setProblem(await turnOnPush())
    else await forgetPush()
    setState(await pushState())
    setBusy(null)
  }
  const test = async () => {
    setBusy("test")
    if (!(await sendTestPush())) showToast("The test couldn't be sent. Turn it off and on")
    setBusy(null)
  }

  const on = busy === "on" || (state === "on" && busy !== "off")
  const why = (state && WHY_NOT[state]) || problem
  return (
    <ReadingPanel title="Notifications">
      <FormSection title="Before a Duty">
        <ToggleRow
          label="Aircraft Not Landed"
          description={why || "This device"}
          checked={on}
          disabled={busy !== null || state === null || !!WHY_NOT[state]}
          onCheckedChange={(v) => void change(v)}
        />
        <SelectRow
          label="Down By"
          value={String(lead)}
          options={ALERT_LEADS_MIN.map((m) => ({ value: String(m), label: `${m} min before report` }))}
          onValueChange={(v) => void updateDutyTimes({ aircraftAlertMin: Number(v) })}
        />
      </FormSection>
      {state === "on" && (
        <ActionStack>
          <ActionRow label={busy === "test" ? "Sending…" : "Send a Test"} icon={<BellRing />} disabled={busy !== null} onClick={() => void test()} />
        </ActionStack>
      )}
    </ReadingPanel>
  )
}
