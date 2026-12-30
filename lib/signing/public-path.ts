/**
 * The signer's page (`/sign`) is not the app: whoever opens it has no account,
 * and wants none. So none of the app's own machinery runs there — no sign-in
 * guard (or passkey sheet), no service worker, no lock on zooming.
 */
export const SIGN_PATH = "/sign"

export const isSignPath = (pathname: string | null | undefined): boolean => pathname === SIGN_PATH || !!pathname?.startsWith(`${SIGN_PATH}/`)
