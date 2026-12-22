"use client"

import { useId } from "react"

/**
 * The two hidden inputs a photo comes in by — ONE PER SOURCE. A single image
 * input with no `capture` was meant to bring up the OS sheet offering both —
 * and on iOS it does — but Android 14+ answers `image/*` with its Photo
 * Picker, which has no camera: the pilot could only choose a photo. With
 * `capture` the camera opens directly; without it, the library.
 *
 * A control opens one by being its LABEL, so the picker opens as the tap's
 * own default action: iOS opens a file input only inside the gesture.
 */
export function usePhotoInputs(onFile: (file: File) => void) {
  const ids = useId()
  const cameraId = `${ids}-camera`
  const libraryId = `${ids}-library`
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (file?.type.startsWith("image/")) onFile(file)
  }
  const inputs = (
    <>
      <input id={cameraId} type="file" className="hidden" accept="image/*" capture="environment" onChange={onChange} />
      <input id={libraryId} type="file" className="hidden" accept="image/*" onChange={onChange} />
    </>
  )
  // A label is not activated by Enter/Space, so the keyboard opens the input
  // itself — a key press is a gesture, so the browser allows it.
  const keyOpens = (inputId: string, after?: () => void) => (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return
    e.preventDefault()
    document.getElementById(inputId)?.click()
    after?.()
  }
  return { cameraId, libraryId, inputs, keyOpens }
}
