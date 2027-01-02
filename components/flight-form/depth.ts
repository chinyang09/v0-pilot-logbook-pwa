/** How far down the form was read, and whether its lower sections may wait a beat. */

/** Where a mounting form restores its depth from (see the scroll restore). */
export const SCROLL_STORAGE_KEY = "flight-form-scroll";
/**
 * A saved depth the first screen (the FLIGHT section and the screen's height
 * of room under it) can always be restored to without the sections below.
 */
const LOWER_DEFER_MAX_DEPTH_PX = 400;
/** The groups the sections under the first screen mount in: duty, approaches and the signature; crew and time; the rest. */
export const LOWER_STAGES = 3;

/**
 * Whether a form mounting now may leave the sections under its first screen
 * for a beat later: only when the depth it will restore is within reach of
 * the first screen — a deeper one needs the whole form to scroll to.
 */
export function mayDeferLowerSections(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const saved = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    const depth = saved ? Number(saved.split("|")[1]) : 0;
    return !Number.isFinite(depth) || depth <= LOWER_DEFER_MAX_DEPTH_PX;
  } catch {
    return false;
  }
}

/** A flight created this recently is being filled in, from the top. */
export const FRESH_FLIGHT_MS = 60_000;
