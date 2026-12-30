"use client"

import { DetailFormPanel } from "@/components/ui/detail-form-panel"
import { PanelMessage } from "@/components/ui/page-loading"
import { useCrewForm } from "@/hooks/use-crew-form"
import { CrewFormBody } from "@/components/crew-form-body"
import { CrewFlyingTogether } from "@/components/crew-flying-together"
import { FormSection } from "@/components/ui/form-section"
import { NoteText } from "@/components/briefing/note-text"
import { updatePersonnel } from "@/lib/db"
import type { Personnel } from "@/types/entities/crew.types"

interface CrewDetailPanelProps {
  crewId: string
  /** New-entry mode: renders the form in create state (used by desktop [+]). */
  isNew?: boolean
  /** New-entry mode: what the list was being searched for. */
  search?: string
  onUpdated?: (saved?: Personnel | null) => void
  /** Called when back button is pressed (mobile overlay dismiss) */
  onBack?: () => void
  /** New-entry mode only: dismiss the create form without saving. */
  onCancelNew?: () => void
}

/**
 * A crew card in the detail panel — the same `DetailFormPanel` a currency or a
 * duty opens in: the person's name as the title, every field editable in
 * place, and Cancel / Save in the header only once something has changed.
 */
export function CrewDetailPanel({ crewId, isNew = false, search, onUpdated, onCancelNew }: CrewDetailPanelProps) {
  const form = useCrewForm({
    id: crewId,
    isNew,
    search,
    onSaved: (saved) => onUpdated?.(saved),
  })
  const { crew, isLoading, isDirty, isSaving, formData } = form

  // Silent wait: return null to keep previous panel content visible (no flash)
  if (isLoading && !crew && !isNew) {
    return null
  }

  if (!crew && !isNew) {
    return (
      <PanelMessage
        title="Crew Member Not Found"
        description="Deleted, or not synced to this device yet."
      />
    )
  }

  const canSave = !!formData.name.trim()
  return (
    <DetailFormPanel
      title={isNew ? "New Crew Member" : crew?.name || "Crew Member"}
      dirty={isDirty}
      canSave={canSave}
      saving={isSaving}
      status={canSave ? null : "A name is needed to save."}
      onSave={() => void form.handleSave()}
      unsaved={isDirty ? (isNew ? "New crew member" : crew?.name || "Crew member") : null}
      onKeep={
        isNew
          ? undefined
          : async () => {
              if (!(await form.handleSave())) throw new Error("Not saved")
            }
      }
      // In new-entry mode Cancel dismisses the create form; otherwise it
      // puts the card back the way it is stored.
      onCancel={isNew ? (onCancelNew ?? (() => {})) : form.resetForm}
    >
      {/* What a pilot opens a crew card for, ahead of the fields to edit. */}
      {!isNew && crew && !crew.isMe && <CrewFlyingTogether crewId={crew.id} name={crew.name} />}
      {/* What to remember of them, beside when it was. It was a one-line
          "Comment" under Phone, and of 105 cards not one had any. Kept as it
          is typed, like an airport's notes: there is nothing to save. */}
      {!isNew && crew && !crew.isMe && (
        <FormSection title="Your Notes">
          <div className="px-4 py-3">
            <NoteText
              key={crew.id}
              label={`Notes on ${crew.name}`}
              value={crew.comment ?? ""}
              placeholder="Add"
              className="text-base"
              onCommit={(t) => void updatePersonnel(crew.id, { comment: t.trim() }).then(() => onUpdated?.())}
            />
          </div>
        </FormSection>
      )}
      <CrewFormBody
        formData={formData}
        mayBeMe={form.mayBeMe}
        updateField={form.updateField}
        handleIsMeChange={form.handleIsMeChange}
        toggleRole={form.toggleRole}
      />
    </DetailFormPanel>
  )
}
