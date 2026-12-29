/**
 * Slides of the shell's big pieces — the sidebar and the content it pushes,
 * the detail panel expanding — started TOGETHER and from their first frame.
 *
 * The commit that opens one lays the whole shell out again, and that costs
 * several frames on an iPad. Started inside it, a 200 ms slide was most of the
 * way through by the time anything was drawn, and two pieces moved by
 * different means (one an animation, one a CSS transition) started on
 * different clocks: the content stood 130 px ahead of the sidebar pushing it
 * (the owner's recording, 28 Dec 2026). So each is held on its first keyframe
 * and all of a commit's are let go in one frame, once that commit is drawn.
 */

let held: Animation[] = []

const listeners = new Set<(running: boolean) => void>()

/** Told as a slide starts (`true`) and ends (`false`), once each: what is
 *  placed on the SCREEN over a sliding panel follows it meanwhile. */
export function onSlide(listener: (running: boolean) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** `el.animate`, held until the commit it was started in has been drawn. */
export function slide(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation {
  const anim = el.animate(frames, opts)
  anim.pause()
  if (held.length === 0) {
    // The first callback runs before the commit is drawn, the second after.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const all = held
        held = []
        // One cancelled meanwhile (tapped again at once) is not started again.
        for (const a of all) if (a.playState === "paused") a.play()
      }),
    )
  }
  held.push(anim)
  listeners.forEach((l) => l(true))
  let over = false
  const end = () => {
    if (over) return
    over = true
    listeners.forEach((l) => l(false))
  }
  anim.addEventListener("finish", end)
  anim.addEventListener("cancel", end)
  return anim
}
