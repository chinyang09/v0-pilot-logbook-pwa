import { DEVICE_HEADER, IPAD, isIPad } from "@/lib/utils/user-agent"

/** Said wherever a request got no answer, in place of the browser's own words. */
export const NO_ANSWER = "Couldn't reach the server. Check your connection and try again."

/**
 * `fetch` for something the pilot asked for and is watching: signing in, a
 * passkey, the account. Bounded, because a network can take a request and
 * never answer it (hotel Wi-Fi) and the button then span for minutes; and
 * failing in words, where `err.message` read "Failed to fetch".
 */
export async function askServer(input: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  try {
    const headers = new Headers(init.headers)
    if (isIPad(navigator)) headers.set(DEVICE_HEADER, IPAD)
    return await fetch(input, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new Error(NO_ANSWER)
  }
}
