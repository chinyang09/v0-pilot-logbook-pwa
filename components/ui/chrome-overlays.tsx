/**
 * Overlay helpers for the header and modal backdrops.
 *
 * `ChromeBand` is THE header treatment — the main panel, the detail panel and
 * the mobile detail overlay all render it (see `components/desktop-layout.tsx`).
 * After the Claude app (the owner, Dec 2026: "instead of blur header at the
 * top, follow image 1 and 2"): a SOLID bar in `--chrome` — darker than the
 * ground in the dark theme, the card's white in the light — over the status
 * bar and the 44px controls, and the page under it a SHEET with rounded top
 * corners. `SheetCorners` draws those corners where the sheet meets the bar,
 * so whatever scrolls under the bar does so behind two rounded fillets; a page
 * with a large title paints the title's band in `--chrome` too
 * (`.chrome-ground`) and opens its sheet (`.page-sheet`) under it, so the
 * sheet's own rounded top rises into the fillets as the title flies up.
 *
 * It was a progressive blur under a darkening veil (`ChromeFade`) until then.
 * Nothing here has a `backdrop-filter`: a solid band costs one paint.
 */

"use client";

import { cn } from "@/lib/utils";

/** The header band: solid `--chrome`, exactly the bar's height. */
export function ChromeBand({ className }: { className?: string }) {
  return <div aria-hidden className={cn("chrome-band pointer-events-none absolute inset-0 z-0", className)} />;
}

/**
 * The sheet's two top corners under the bar: `--chrome` fillets at
 * `--chrome-top`, the radius of `--sheet-radius`. Static paint (two radial
 * gradients), over whatever scrolls beneath — the content passes under the
 * bar through a rounded mouth, as the Claude app's does. Placed in each panel
 * (absolute, so its parent must be `relative`), never on the viewport, so a
 * split layout rounds each panel's own corners.
 */
/**
 * The sheet's corners at the bar, with the hairline along its top (the
 * Claude app's edge). `slot` says whose title can stand over the sheet —
 * while it does, the hairline is not drawn (`html[data-title-open-*]`).
 */
export function SheetCorners({ className, slot = "main" }: { className?: string; slot?: "main" | "detail" }) {
  return <div aria-hidden data-slot={slot} className={cn("sheet-corners pointer-events-none absolute inset-x-0 z-[98]", className)} />;
}

/**
 * Backdrop scrim for a full-app modal. `bg-black/50` reads fine over a dark
 * app but turns a light theme (white panels, the sidebar) into grey mush —
 * so the veil is much lighter in light mode and leans on the blur instead.
 */
export const MODAL_SCRIM = "bg-black/15 dark:bg-black/50";

/**
 * Radial progressive DARKENING for a modal backdrop: heaviest right around the
 * dialog, clearing toward the edges of the screen so the app stays legible
 * behind it.
 *
 * It was a radial progressive BLUR — three full-viewport `backdrop-filter`
 * layers, each sampling the output of the one below. That is a chain rather
 * than a sum, and on a weak mobile GPU the whole stack recomputes whenever the
 * backdrop or its own opacity changes. A gradient does the same job for one
 * paint: the dialog separates from the page because the page is DARKER around
 * it, not because it is softer.
 *
 * Keeping the same ellipse and the same stops means the falloff is unchanged —
 * only what falls off is different.
 *
 * `opacity`/`transition` are still per LAYER rather than on a wrapper, because
 * a caller that fades this wants a composited fade and a wrapper would add a
 * stacking layer for nothing. (The backdrop-root hazard that used to make this
 * mandatory is gone with the filter, but the shape is worth keeping: it is one
 * element either way.)
 */
export function RadialBlurBackdrop({
  className,
  /** 0–1. */
  opacity = 1,
  /** CSS transition for that opacity, e.g. `opacity 340ms ease`. */
  transition,
}: {
  className?: string;
  opacity?: number;
  transition?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0", className)}
      style={{
        background:
          "radial-gradient(ellipse 70% 60% at 50% 50%, var(--modal-scrim-core) 0%, var(--modal-scrim-core) 24%, transparent 68%)",
        opacity,
        transition,
      }}
    />
  );
}
