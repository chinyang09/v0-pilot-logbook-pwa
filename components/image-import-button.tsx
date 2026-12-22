"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence } from "framer-motion"
import { MorphSurface, controlBox, menuHeight, placeOver, type Placement } from "@/components/ui/option-menu"
import { Camera, Images } from "lucide-react"
import { Button } from "@/components/ui/button"
import { warmOCR } from "@/lib/ocr/ocr-service"
import { usePhotoInputs } from "@/components/photo-inputs"
import { useBackDismiss } from "@/hooks/use-back-dismiss"

export { NO_TIMES_READ, type PhotoReadNotes } from "@/components/photo-reader"

interface ImageImportButtonProps {
  /** A photo chosen or taken — the form's reader (`usePhotoReader`) reads it. */
  onFile: (file: File) => void
  /** A photo is being read: the button waits. */
  busy?: boolean
  variant?: "ghost" | "default" | "outline"
  size?: "sm" | "default" | "lg" | "icon" | "icon-sm"
  className?: string
}

/**
 * The camera in the flight form's header: Take Photo or Choose Photo, from a
 * menu that grows out of the button. The reading itself is the form's
 * (`usePhotoReader`), shared with the row above the times and with a photo
 * that arrives from outside.
 */
export function ImageImportButton({
  onFile,
  busy = false,
  variant = "ghost",
  size = "icon",
  className = "",
}: ImageImportButtonProps) {
  const { cameraId, libraryId, inputs, keyOpens } = usePhotoInputs(onFile)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // Where the source menu hangs, read off the button in the tap.
  const [menuAt, setMenuAt] = useState<Placement | null>(null)

  return (
    <>
      {inputs}
      <Button
        ref={buttonRef}
        variant={variant}
        size={size}
        className={className}
        disabled={busy}
        aria-label="Read times from a photo"
        aria-haspopup="menu"
        aria-expanded={menuAt !== null}
        // The press is the earliest sign a photo is coming: wake the engine
        // that will read it while the pilot is still taking it.
        onPointerDown={() => warmOCR()}
        onClick={() => {
          warmOCR()
          const el = buttonRef.current
          // The menu grows out of the button's capsule, its corner on the
          // capsule's (`controlBox`, `placeOver`) — two rows under a heading.
          if (el) {
            const { rect, hide, fill, corners } = controlBox(el)
            setMenuAt(placeOver(rect, menuHeight(2), 208, hide, fill, corners))
          }
        }}
      >
        {/* No spinner: the processing dialog covers this button and says
            what is happening, and a spinning icon behind it is a repaint
            every frame while the photo is being read. */}
        <Camera className="h-4 w-4" />
      </Button>
      <PhotoSourceMenu at={menuAt} cameraId={cameraId} libraryId={libraryId} keyOpens={keyOpens} onClosed={() => setMenuAt(null)} />
    </>
  )
}

/**
 * Camera or library — the app's own menu face (`.menu-surface`, 44px rows),
 * hung off the button. Each row is a LABEL for its input, so the picker opens
 * as the tap's own default action: iOS opens a file input only inside the
 * gesture, and the OptionMenu applies a choice after a history round trip,
 * which is outside it.
 */
function PhotoSourceMenu({
  at,
  cameraId,
  libraryId,
  keyOpens,
  onClosed,
}: {
  at: Placement | null
  cameraId: string
  libraryId: string
  keyOpens: (inputId: string, after?: () => void) => (e: React.KeyboardEvent) => void
  onClosed: () => void
}) {
  const dismiss = useBackDismiss(at !== null, onClosed)
  // Focus moves INTO the menu as it opens (Muse audit, Dec 2026): Escape is
  // handled on the menu, so with focus left on the button it did nothing, and
  // a keyboard had to Tab to reach the first row.
  const open = at !== null
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => document.getElementById(`${cameraId}-row`)?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(id)
  }, [open, cameraId])
  if (typeof document === "undefined") return null
  const onKey = (inputId: string) => keyOpens(inputId, dismiss)
  const row =
    "relative z-[2] flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 text-[15px] hover:bg-[var(--on-surface-fill-soft)] active:bg-[var(--on-surface-fill)]"
  return createPortal(
    <AnimatePresence>
      {at && (
        <>
          <div key="scrim" aria-hidden className="fixed inset-0 z-[200]" onPointerDown={(e) => (e.preventDefault(), dismiss())} />
          <MorphSurface
            key="menu"
            role="menu"
            label="Photo"
            placement={at}
            glyph={<Camera className="h-4 w-4" />}
            className="py-1.5"
            onKeyDown={(e) => e.key === "Escape" && dismiss()}
          >
            <div className="px-4 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Photo
            </div>
            <label id={`${cameraId}-row`} htmlFor={cameraId} role="menuitem" tabIndex={0} className={row} onClick={() => dismiss()} onKeyDown={onKey(cameraId)}>
              <Camera className="h-4 w-4 text-muted-foreground" aria-hidden />
              Take Photo
            </label>
            <label htmlFor={libraryId} role="menuitem" tabIndex={0} className={row} onClick={() => dismiss()} onKeyDown={onKey(libraryId)}>
              <Images className="h-4 w-4 text-muted-foreground" aria-hidden />
              Choose Photo
            </label>
          </MorphSurface>
        </>
      )}
    </AnimatePresence>,
    document.body
  )
}
