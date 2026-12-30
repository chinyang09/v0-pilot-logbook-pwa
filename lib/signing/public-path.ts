/**
 * The signer's page (`/sign`) is not the app: whoever opens it has no account,
 * and wants none. So none of the app's own machinery runs there — no sign-in
 * guard (or passkey sheet), no service worker, no lock on zooming.
 */
export const SIGN_PATH = "/sign"

export const isSignPath = (pathname: string | null | undefined): boolean => pathname === SIGN_PATH || !!pathname?.startsWith(`${SIGN_PATH}/`)

/**
 * The link's secret stands in the PATH. It stood after a `#`, which no server
 * is ever sent, and Telegram's preview card opens the address it was itself
 * answered at: without it, "Nothing to Open" (the owner's video, 31 Dec 2026),
 * and the card is the bigger thing to tap. By itself it still opens nothing:
 * the staff number is asked, and five wrong ones lock it.
 */
export const signPath = (token: string) => `${SIGN_PATH}/${token}`

/** The secret of the link this page was opened by, the ones sent with a `#` too. */
export const tokenOf = (l: { pathname: string; hash: string }): string => (l.pathname.startsWith(`${SIGN_PATH}/`) ? l.pathname.slice(SIGN_PATH.length + 1) : l.hash.slice(1))
