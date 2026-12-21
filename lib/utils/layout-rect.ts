/**
 * An element's box where LAYOUT puts it, with the transforms above it taken
 * out. `getBoundingClientRect` answers where the element is DRAWN, and a page
 * transition slides the whole page (`nav-from-left` and the rest): a box read
 * mid-slide is up to a tenth of the screen out, and anything that stores it
 * (the Flight Deck's open card, placed on the screen as `fixed`) stays that
 * far out once the slide has ended — the owner's offset card after Back from
 * FDP, Currencies or a briefing (Dec 2026).
 *
 * Only translation is taken out: no page transition scales any more, and a
 * scale would need the whole matrix chain for a box that is not moving.
 */

export interface LayoutRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/** One computed `translate` value ("none", "12px", "-10% 4px") in px. */
export function parseTranslate(value: string, width: number, height: number): { x: number; y: number } {
  if (!value || value === "none") return { x: 0, y: 0 }
  const [tx = "0", ty = "0"] = value.trim().split(/\s+/)
  const px = (v: string, of: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * of : parseFloat(v) || 0)
  return { x: px(tx, width), y: px(ty, height) }
}

/** How far the transforms on `el` and every ancestor move it, in px. */
export function slideOf(el: Element): { x: number; y: number } {
  let x = 0
  let y = 0
  for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
    const cs = getComputedStyle(n)
    if (cs.transform && cs.transform !== "none") {
      const m = new DOMMatrixReadOnly(cs.transform)
      x += m.m41
      y += m.m42
    }
    if (cs.translate && cs.translate !== "none") {
      const t = parseTranslate(cs.translate, (n as HTMLElement).offsetWidth ?? 0, (n as HTMLElement).offsetHeight ?? 0)
      x += t.x
      y += t.y
    }
  }
  return { x, y }
}

/** `el`'s box where layout puts it — its drawn box less any slide above it. */
export function layoutRectOf(el: Element): LayoutRect {
  const r = el.getBoundingClientRect()
  const s = slideOf(el)
  return { left: r.left - s.x, top: r.top - s.y, right: r.right - s.x, bottom: r.bottom - s.y, width: r.width, height: r.height }
}
