"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils/index"
import { MODAL_SCRIM } from "@/components/ui/chrome-overlays"
import { useBackDismiss } from "@/hooks/use-back-dismiss"

/**
 * Every dialog in the app closes on the SYSTEM BACK gesture.
 *
 * Radix handles Escape, which is the desktop half of "get me out of here" — on
 * Android the other half is the edge swipe, and that is a history `back()` no
 * dialog was listening for. The router navigated and the dialog, portalled to
 * `document.body`, stayed up over whatever page arrived. Wiring it here rather
 * than at each call site is what keeps every modal answering the gesture the
 * same way; all of this app's dialogs are controlled, so intercepting the close
 * half of `onOpenChange` reaches all of them.
 *
 * An UNCONTROLLED dialog (no `open` prop) keeps Radix's own behaviour — there
 * is no open state here to drive the marker entry from.
 */
function Dialog({
  open,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const onOpenChangeRef = React.useRef(onOpenChange)
  React.useEffect(() => {
    onOpenChangeRef.current = onOpenChange
  })

  const dismiss = useBackDismiss(open === true, () => onOpenChangeRef.current?.(false))

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (next) {
        onOpenChangeRef.current?.(true)
        return
      }
      // Closing goes through the history entry, so an action that navigates on
      // the way out isn't undone by our own `back()`. See useBackDismiss.
      dismiss()
    },
    [dismiss],
  )

  return (
    <DialogPrimitive.Root
      data-slot="dialog"
      open={open}
      onOpenChange={open === undefined ? onOpenChange : handleOpenChange}
      {...props}
    />
  )
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

const DIALOG_MOTION =
  "ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=open]:duration-[240ms] data-[state=closed]:duration-[180ms]"

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-[105]",
        // The app's clock: in on the panel curve over PANEL_MS, out over EXIT_MS.
        DIALOG_MOTION,
        // Black at 50% is invisible over a dark app and grey mush over a light
        // one — the veil is much lighter in light mode. See MODAL_SCRIM.
        MODAL_SCRIM,
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  overlayClassName,
  children,
  showCloseButton = true,
  backdropSlot,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** Extra classes for the backdrop overlay (e.g. a higher z-index). */
  overlayClassName?: string
  /**
   * Decorative layer rendered between the overlay and the panel, inside the
   * same portal. Lets a dialog add its own backdrop treatment (e.g. a radial
   * progressive blur) without being clipped by the panel's `overflow-hidden`
   * and transform.
   */
  backdropSlot?: React.ReactNode
}) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      {backdropSlot}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          // The app's own alert surface (design audit, Dec 2026): the card, its
          // 16px corners and its motion — it settles in from 105% on the
          // panel curve and leaves on EXIT_MS. It was the stock dialog: 8px
          // corners on the page colour and a 95% zoom on its own timing, so the
          // import screens looked like a different app.
          "bg-card data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-105 fixed top-[50%] left-[50%] z-[110] grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl border p-6 shadow-lg outline-none sm:max-w-lg",
          DIALOG_MOTION,
          className
        )}
        {...props}
      >
        {children}
        {/* A 16px icon is the whole button; the ::after takes the target to 40px. */}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 after:absolute after:-inset-3 after:content-['']"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
