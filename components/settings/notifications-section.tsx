"use client"

import { useState } from "react"
import { BellRing } from "lucide-react"
import { usePushState, usePushStopped } from "@/hooks/use-push-state"
import { usePreferences } from "@/components/providers/preferences-provider"
import { ActionRow, ActionStack } from "@/components/ui/action-row"
import { ReadingPanel } from "@/components/ui/detail-form-panel"
import { FormSection } from "@/components/ui/form-section"
import { SelectRow, ToggleRow } from "@/components/ui/settings-row"
import { ALERT_LEADS_MIN } from "@/lib/alerts/inbound-alert"
import { forgetPush, sendTestPush, turnOnPush, type PushState } from "@/lib/alerts/client"
import { showToast } from "@/lib/utils/undo-toast"

const WHY_NOT: Partial<Record<PushState, string>> = {
  unsupported: "Not on this browser",
  install: "Add the app to the Home Screen first",
  blocked: "Blocked in this device's settings",
}

/**
 * Settings › Notifications: the aircraft not down in time for the report
 * (`lib/alerts/inbound-alert.ts`), a document running out and a backup due
 * (`reminders.ts`). On and off is this DEVICE's; what is told is the pilot's.
 */
export function NotificationsSection() {
  const { preferences, updateDutyTimes } = usePreferences()
  // Read again back from the device's own settings, where it may have been unblocked.
  const [state, read] = usePushState()
  const [busy, setBusy] = useState<"on" | "off" | "test" | null>(null)
  const [problem, setProblem] = useState("")
  const { aircraftAlertMin: lead, documentAlert, backupAlert } = preferences.dutyTimeDefaults

  const change = async (on: boolean) => {
    setBusy(on ? "on" : "off")
    setProblem("")
    if (on) setProblem(await turnOnPush())
    else await forgetPush()
    await read()
    setBusy(null)
  }
  const test = async () => {
    setBusy("test")
    if (!(await sendTestPush())) showToast("The test couldn't be sent. Turn it off and on")
    setBusy(null)
  }

  const on = busy === "on" || (state === "on" && busy !== "off")
  const stopped = usePushStopped(state === "on")
  const why = (state && WHY_NOT[state]) || problem || (stopped ? "Not running at the moment" : "")
  return (
    <ReadingPanel title="Notifications">
      <FormSection>
        <ToggleRow
          label="Notifications"
          description={why || "This device"}
          checked={on}
          disabled={busy !== null || state === null || !!WHY_NOT[state]}
          onCheckedChange={(v) => void change(v)}
        />
      </FormSection>
      <FormSection title="Tell Me">
        <SelectRow
          label="Aircraft Not Landed"
          value={String(lead)}
          options={[...ALERT_LEADS_MIN.map((m) => ({ value: String(m), label: `${m} min before` })), { value: "0", label: "Off" }]}
          onValueChange={(v) => void updateDutyTimes({ aircraftAlertMin: Number(v) })}
        />
        <ToggleRow label="Document Running Out" checked={documentAlert} onCheckedChange={(v) => void updateDutyTimes({ documentAlert: v })} />
        <ToggleRow label="Full Backup Due" checked={backupAlert} onCheckedChange={(v) => void updateDutyTimes({ backupAlert: v })} />
      </FormSection>
      {state === "on" && (
        <ActionStack>
          <ActionRow label={busy === "test" ? "Sending…" : "Send a Test"} icon={<BellRing />} disabled={busy !== null} onClick={() => void test()} />
        </ActionStack>
      )}
    </ReadingPanel>
  )
}
