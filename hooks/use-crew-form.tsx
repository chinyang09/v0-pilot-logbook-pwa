"use client"

import { showToast } from "@/lib/utils/undo-toast"
import { useState, useEffect, useCallback, useMemo, useRef } from "react"
import {
  getPersonnelById,
  updatePersonnel,
  addPersonnel,
  getAllPersonnel,
  type Personnel,
} from "@/lib/db"
import { mutate } from "swr"
import { CACHE_KEYS } from "@/hooks/data"
import { formPatch } from "@/lib/utils/form-patch"
import { pickSelfCard } from "@/lib/utils/self-card"

export const CREW_ROLE_OPTIONS = ["PIC", "SIC", "Instructor", "Examiner"] as const
export type CrewRole = (typeof CREW_ROLE_OPTIONS)[number]

export interface CrewFormData {
  name: string
  crewId: string
  organization: string
  roles: CrewRole[]
  licenceNumber: string
  email: string
  phone: string
  comment: string
  isMe: boolean
  favorite: boolean
  /** Self card: the seat — captain (`defaultPIC`) or first officer
   *  (`defaultSIC`). See `seatOf`. */
  defaultPIC: boolean
  defaultSIC: boolean
  /** Self card, first officer: a flown leg is logged as this. Null = never
   *  set on the card (the old Import Defaults value still applies). */
  pfRole: "SIC" | "PICUS" | null
  /** Self card: the PICUS check-out date (ISO), "" when not set. */
  pfRoleFrom: string
}

const EMPTY_FORM: CrewFormData = {
  name: "",
  crewId: "",
  organization: "",
  roles: [],
  licenceNumber: "",
  email: "",
  phone: "",
  comment: "",
  isMe: false,
  favorite: false,
  defaultPIC: false,
  defaultSIC: false,
  pfRole: null,
  pfRoleFrom: "",
}

/** A new card starts with what was searched for: a name as it is written on a roster, or a staff number. */
export function crewFormFromSearch(search: string): CrewFormData {
  const text = search.trim().replace(/\s+/g, " ")
  if (!text) return EMPTY_FORM
  if (/^\d+$/.test(text)) return { ...EMPTY_FORM, crewId: text }
  return { ...EMPTY_FORM, name: text === text.toLowerCase() ? text.replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : text }
}

function formFromCrew(data: Personnel): CrewFormData {
  return {
    name: data.name || "",
    crewId: data.crewId || "",
    organization: data.organization || "",
    roles: data.roles || [],
    licenceNumber: data.licenceNumber || "",
    email: data.contact?.email || "",
    phone: data.contact?.phone || "",
    comment: data.comment || "",
    isMe: data.isMe || false,
    favorite: data.favorite || false,
    defaultPIC: data.defaultPIC || false,
    defaultSIC: data.defaultSIC || false,
    pfRole: data.pfRole ?? null,
    pfRoleFrom: data.pfRoleFrom ?? "",
  }
}

/** The record a crew form describes — one mapping for the save and its baseline. */
function personnelFromForm(formData: CrewFormData) {
  return {
    name: formData.name.trim(),
    crewId: formData.crewId.trim() || undefined,
    organization: formData.organization.trim() || undefined,
    roles: formData.roles.length > 0 ? formData.roles : undefined,
    licenceNumber: formData.licenceNumber.trim() || undefined,
    contact:
      formData.email.trim() || formData.phone.trim()
        ? {
            email: formData.email.trim() || undefined,
            phone: formData.phone.trim() || undefined,
          }
        : undefined,
    comment: formData.comment.trim() || undefined,
    isMe: formData.isMe,
    favorite: formData.favorite,
    // The seat and the PF convention describe the PILOT, so they only
    // mean anything on the self card.
    defaultPIC: formData.isMe && formData.defaultPIC,
    defaultSIC: formData.isMe && formData.defaultSIC,
    pfRole: formData.isMe ? formData.pfRole : null,
    pfRoleFrom: (formData.isMe && formData.pfRoleFrom) || null,
  }
}

/**
 * Shared crew form state + persistence used by both the crew detail panel and
 * the full-page crew route (incl. "new" mode). Navigation/chrome is left to the
 * caller via {@link onSaved}.
 */
export function useCrewForm({
  id,
  isNew,
  onSaved,
  search = "",
}: {
  id: string
  isNew: boolean
  /** New card: what the crew list was being searched for (`crewFormFromSearch`). */
  search?: string
  onSaved?: (saved: Personnel | null) => void
}) {
  const [crew, setCrew] = useState<Personnel | null>(null)
  const [isLoading, setIsLoading] = useState(!isNew)
  const [isSaving, setIsSaving] = useState(false)
  /** Another card that is the pilot's own; undefined until read. */
  const [existingSelfId, setExistingSelfId] = useState<string | null | undefined>(undefined)
  const [formData, setFormData] = useState<CrewFormData>(() => (isNew ? crewFormFromSearch(search) : EMPTY_FORM))

  const prevIdRef = useRef(id)
  useEffect(() => {
    let mounted = true
    const idChanged = id !== prevIdRef.current
    prevIdRef.current = id
    if (idChanged) setIsSaving(false)
    if (!crew && !isNew) setIsLoading(true)

    const load = async () => {
      const all = await getAllPersonnel()
      if (!mounted) return
      setExistingSelfId(pickSelfCard(all.filter((p) => p.id !== id))?.id || null)
      if (isNew) {
        setIsLoading(false)
        return
      }
      try {
        const data = await getPersonnelById(id)
        if (!mounted) return
        if (data) {
          setCrew(data)
          setFormData(formFromCrew(data))
        }
      } catch (error) {
        console.error("Failed to load crew:", error)
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    load()
    return () => {
      mounted = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew])

  /**
   * The form is ALWAYS editable, like every other record's (a currency, a
   * duty, a flight): Cancel and Save appear once something differs from the
   * stored card. It used to open read-only behind an Edit button — the one
   * record in the app that did, with "Name *" and "-" placeholders in a view
   * nothing could be typed into.
   */
  const isDirty = useMemo(
    () =>
      isNew ||
      (crew != null &&
        Object.keys(formPatch(personnelFromForm(formData), personnelFromForm(formFromCrew(crew)))).length > 0),
    [isNew, crew, formData]
  )

  const updateField = useCallback(
    (field: keyof CrewFormData, value: string | boolean | string[] | null) => {
      setFormData((prev) => ({ ...prev, [field]: value }))
    },
    []
  )

  // Only the FORM changes here. It used to un-flag the current self card in
  // the database the moment the switch moved — before Save, and untouched by
  // Cancel — so a stray flip on an always-editable card left the logbook with
  // no self card at all. `handleSave` clears the other flags when it commits.
  const handleIsMeChange = useCallback((checked: boolean) => {
    setFormData((prev) => ({ ...prev, isMe: checked }))
  }, [])

  const toggleRole = useCallback((role: CrewRole) => {
    setFormData((prev) => ({
      ...prev,
      roles: prev.roles.includes(role)
        ? prev.roles.filter((r) => r !== role)
        : [...prev.roles, role],
    }))
  }, [])

  const handleSave = useCallback(async (): Promise<Personnel | null> => {
    if (!formData.name.trim()) return null
    setIsSaving(true)
    try {
      if (formData.isMe) {
        // EVERY other flagged card, not just the one this page found: two
        // devices can each have chosen a different one before syncing.
        const others = (await getAllPersonnel()).filter((p) => p.isMe && p.id !== (crew?.id ?? id))
        for (const other of others) await updatePersonnel(other.id, { isMe: false })
      }
      const personnelData = personnelFromForm(formData)
      let saved: Personnel | null = null
      if (isNew) {
        saved = await addPersonnel(personnelData)
      } else if (crew) {
        // Only what was edited HERE. The card was loaded when the page
        // opened, and saving that whole copy put back anything another device
        // had changed on it since — the same stale-snapshot overwrite the
        // flight form had (see `lib/utils/form-patch.ts`).
        const patch = formPatch(personnelData, personnelFromForm(formFromCrew(crew)))
        saved = Object.keys(patch).length > 0 ? await updatePersonnel(crew.id, patch) : crew
        setCrew(saved)
      } else {
        saved = await updatePersonnel(id, personnelData)
      }

      await mutate(CACHE_KEYS.personnel)
      onSaved?.(saved)
      return saved
    } catch (error) {
      console.error("Failed to save crew:", error)
      showToast(`Couldn’t save ${formData.name.trim()}`)
      return null
    } finally {
      setIsSaving(false)
    }
  }, [formData, isNew, crew, id, onSaved])

  const resetForm = useCallback(() => {
    if (crew) setFormData(formFromCrew(crew))
  }, [crew])

  return {
    crew,
    isLoading,
    isSaving,
    isDirty,
    // The pilot's own card (as stored, whatever the switch says now), or no card is.
    mayBeMe: !!crew?.isMe || existingSelfId === null,
    formData,
    updateField,
    handleIsMeChange,
    toggleRole,
    handleSave,
    resetForm,
  }
}
