/** How far a page stretches past its end (`components/elastic-pull.tsx`). */

/** The most it ever stretches, read off the owner's recording of the Claude app. */
export const MAX_STRETCH = 0.042

/**
 * The stretch for a finger `pulled` px past the end of a page `height` tall:
 * quick at first, then ever harder to pull, never past `MAX_STRETCH`.
 */
export function elasticStretch(pulled: number, height: number): number {
  if (!(pulled > 0) || !(height > 0)) return 0
  return MAX_STRETCH * (1 - Math.exp((-8 * pulled) / height))
}

/** The stretch of a page thrown at its end at `speed` px a millisecond; nothing for a slow arrival. */
export function impactStretch(speed: number): number {
  if (!(speed > 0.2)) return 0
  return MAX_STRETCH * (1 - Math.exp(-(speed - 0.2)))
}
