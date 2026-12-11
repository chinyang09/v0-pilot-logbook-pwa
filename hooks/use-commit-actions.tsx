"use client"

import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { HeaderTextButton } from "@/components/ui/header-controls"

/**
 * A form's Cancel | Save pair for the header bar — the new-aircraft and
 * new-airport forms each built it by hand (Dec 2026 audit). The node is
 * memoised on the button states only, and the handlers are read through refs,
 * so the bar is not re-registered on every keystroke.
 */
export function useCommitActions({
  onCancel,
  onSave,
  canSave,
  saving,
}: {
  onCancel: () => void
  onSave: () => void
  canSave: boolean
  saving: boolean
}): ReactNode {
  const saveRef = useRef(onSave)
  const cancelRef = useRef(onCancel)
  useLayoutEffect(() => {
    saveRef.current = onSave
    cancelRef.current = onCancel
  })
  return useMemo(
    () => (
      <>
        <HeaderTextButton onClick={() => cancelRef.current()}>Cancel</HeaderTextButton>
        <HeaderTextButton primary disabled={!canSave} onClick={() => saveRef.current()}>
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : "Save"}
        </HeaderTextButton>
      </>
    ),
    [canSave, saving],
  )
}
