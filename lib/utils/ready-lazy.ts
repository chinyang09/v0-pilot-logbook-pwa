import { lazy, type ComponentType, type LazyExoticComponent } from "react"

/**
 * A component in a chunk of its own, that can be fetched AHEAD of its first
 * use and then renders in the same commit as the tap that wants it.
 *
 * `lazy` alone suspends for a frame on a promise that has already resolved,
 * because a promise only ever settles asynchronously. Once the chunk is here,
 * the factory hands React a thenable that settles synchronously inside `then`,
 * which React resolves on the spot.
 */
export function readyLazy<C extends ComponentType<any>>(load: () => Promise<C>): LazyExoticComponent<C> & { warm: () => Promise<void> } {
  let ready: { default: C } | null = null
  const fetch = () => load().then((c) => (ready = { default: c }))
  const Lazy = lazy(() => {
    const held = ready
    if (!held) return fetch()
    return { then: (resolve: (m: { default: C }) => void) => resolve(held) } as unknown as Promise<{ default: C }>
  })
  return Object.assign(Lazy, { warm: async () => void (ready ?? (await fetch().catch(() => {}))) })
}

const whenIdleOnce = (fn: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 2000))

/** Fetch these once the app has gone idle. */
export function warmAtIdle(chunks: readonly { warm: () => Promise<void> }[]): void {
  if (typeof window !== "undefined") whenIdleOnce(() => chunks.forEach((c) => void c.warm()))
}
