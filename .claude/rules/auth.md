---
paths:
  - "lib/auth/**"
  - "app/api/auth/**"
  - "app/api/account/**"
  - "app/?auth?/**"
  - "app/?app?/account/**"
  - "components/providers/auth-provider.tsx"
  - "components/account/**"
  - "hooks/use-session-state.ts"
  - "lib/utils/user-agent.ts"
  - "lib/utils/ask-server.ts"
  - "lib/utils/device.ts"
---

# Signing in, sessions, passkeys, signing out

## Authentication Flow

1. **Registration**: Create callsign → server issues WebAuthn challenge (stores `userId`/`callsign`/`totpSecret` on the challenge doc with `type: "registration"`) → register passkey → `register/complete` consumes the challenge and creates the user from the **server-authored** values (it does not trust client-supplied `userId`/`callsign`/`totpSecret`) → setup TOTP
2. **Login**: server issues WebAuthn challenge → passkey assertion is **cryptographically verified** server-side via `verifyAuthenticationResponse` (challenge binding in `clientDataJSON` + signature against the stored public key + ceremony type) → optional TOTP → session cookie
3. **Silent reauth**: On page load, checks session → if expired, attempts passkey silent auth (same server-side verification)

**Auth security invariants (do not regress):**
- Every passkey login **must** call `verifyAuthenticationResponse` before issuing a session — never trust a `credential.id` lookup alone (credential IDs are not secret). `register/complete` and `register/add-passkey` likewise bind the attestation by checking `clientDataJSON.type === "webauthn.create"` and a matching challenge.
- Challenges are **single-use**: consume them with `findOneAndDelete` (type + expiry checked) so they can't be replayed.
- The WebAuthn signature counter is enforced as strictly-increasing **only when a counter is in use** (either side non-zero) — synced/platform passkeys report `signCount 0` permanently and must not be locked out on their second use.
- TOTP is **single-use**: verify with `verifyTOTPWithCounter` and reject any code whose time-step `counter <= auth.lastTotpCounter` (shared across the TOTP login and callsign-change endpoints). Compare codes in constant time.
- TOTP bookkeeping is **atomic** (`lib/auth/server/totp-attempts.ts`): `claimTotpCounter` is a conditional update only one request can win, and `recordTotpFailure` counts with `$inc`. Read-then-write let parallel guesses skip the 5-attempt lockout and one code log in twice. The callsign change shares the lockout.
- Login challenges are typed `"login"` and consumed only as that type.
- No route returns the session TOKEN in a body — it is the HttpOnly cookie's secret.
- **A session row stores the SHA-256 of the token, never the token**
  (`hashSessionToken`, in the row's `token` field so the unique index still
  holds). Look a row up with `sessionTokenFilter` and recognise the current one
  with `isSessionRowFor` — both also accept a row written before hashing, which
  `upgradeLegacySessionRow` rewrites to the hash on its first use.
- **A store error is not a missing session.** `validateSession` throws (`SessionStoreUnavailableError`) so the route answers 5xx; returning `null` turned a MongoDB cold start into a 401 the client read as "signed out". It also re-sets the cookie when it slides the session forward.

**A 401 during sync is a claim, not proof** (`handleSyncReauth`): the session
probe decides — `valid` retries, `unknown` changes nothing, only `invalid` marks
the session expired. A passkey ceremony is attempted only with live user
activation, and `silentReauth` shares ONE in-flight ceremony; from a background
poll it used to raise the passkey sheet repeatedly. The login page returns to
`/` when the session turns out to be fine, so a pilot sent there by a false
alarm is not left signing in again.

**A session on this device may be SOMEBODY ELSE'S** (27 Dec 2026, live on a real
server: a second pilot's sign-in turned back at "Discard unsynced changes?" left
its cookie, and on the next launch the first pilot's flight was pushed into the
second one's logbook). Three stops: every sync says whose logbook it is
(`userId`), and the server refuses it on another account's cookie (401); the
session check is "valid" only for this device's own pilot (`owner`,
`classifySessionResponse`); a sign-in turned back gives its session up
(`dropForeignSession`).

**No signal while the sign-in page is up opens the logbook** (`onOffline`): a
session found dead at the gate, then airplane mode, kept the brief behind a page
only the server can answer, until the app was killed.

**One device, one account's data.** `syncMeta.dataOwner` records whose data the
device holds. Signing in as a DIFFERENT account clears it first (asking if
anything is unsynced) — it used to push the first account's queued edits into
the second account and pull the second one from the first one's cursors. A
silent reauth answered by another account's passkey is ignored.

Sessions are stored in MongoDB (TTL on `expiresAt`, a BSON Date — `ensureIndexes` creates it; until it did, expired rows were never removed) and mirrored to IndexedDB. Cookies are HttpOnly + Secure + SameSite=Lax. Each session row also stores the request **`userAgent`** (set in `issueSession`) so the account page can label active sessions by device.

**The copy on the device never expires** (`getUserSession`, 27 Dec 2026). It
answered nothing, and deleted itself, 30 days after the server was last reached:
an iPad opened first in the air after a long leave got a sign-in page that needs
the network, with the whole logbook behind it; so did a phone whose clock jumped.
It says WHO; whether the session stands is the server's to say, asked as soon as
it can be reached (`checkSession`, `executeFullSync`).

**Session reactivity & resync interception** (`auth-provider.tsx`):
- A global **session monitor** revalidates `/api/auth/session` on focus, visibility, network-online, an `auth:unauthorized` event, and a slow interval, flipping a reactive **`sessionExpired`** flag so a session revoked elsewhere is reflected without a manual refresh. The route guard sends a logged-in-but-expired user through the custom login flow (keeping local data).
- The sync engine emits `auth:unauthorized` on any 401, and a **locally-expired** session attempts reauth (custom passkey flow) instead of a silent no-op — this is why a manual resync against a dead session now actually prompts re-auth. `ensureValidSession()` gates the manual sync button: it revalidates, runs passkey reauth if needed, and only then syncs. Do **not** restore the silent early-return on expiry.

**Step-up auth** (`lib/auth/server/step-up.ts`): sensitive account actions are gated behind a fresh passkey assertion. `GET /api/account/step-up` issues a user-bound single-use challenge; `verifyStepUpAssertion` verifies it with the same `verifyAuthenticationResponse` path (and advances the counter). Used to **reveal the TOTP seed/QR** (`/api/account/totp/reveal` — never served without it) so a user who lost their authenticator can re-add it, and as an **alternative to TOTP** for changing the callsign.

**Per-device passkeys:** each passkey stores the registering browser's opaque `deviceId` (`getOrCreateDeviceId`, sent on register/add-passkey). The account page uses it to show "Add passkey for this device" vs "This device already has a passkey" (instead of letting `navigator.credentials.create` throw `InvalidStateError` on a duplicate — which is also caught gracefully everywhere as a no-op).

**An iPad says it is one** (`isIPad`, `DEVICE_HEADER`, `lib/utils/user-agent.ts`,
27 Dec 2026): its user agent says Mac, so Active Sessions read "Safari on Mac".
The page sends it with the session check, and the row keeps it (`device`); a
passkey made on one is named for it. A browser Claude drives reads "Claude on
Linux".

## Things to avoid

- Do not let `register/complete-totp` (an account with the authenticator app alone, for a device with no passkey — the owner, Dec 2026) read the user id, callsign or secret from the client, consume its challenge before the code is right, or skip storing the accepted time-step as `lastTotpCounter` — it is held to the same bar as the callsign-and-code sign-in, no lower
- Do not call `fetch` bare for something the pilot tapped and is watching — `askServer`; a network can take a request and never answer it
- Do not issue a session from a passkey route without calling `verifyAuthenticationResponse` — a `credential.id` lookup is not proof of possession (credential IDs aren't secret). Same for `register/complete`/`add-passkey`: bind the attestation to the server-issued challenge (`webauthn.create` + matching challenge)
- Do not trust client-supplied `userId`/`callsign`/`totpSecret` in `register/complete` — read them from the consumed server-issued challenge doc
- Do not re-tighten the WebAuthn counter check to always-strict — synced/platform passkeys report `signCount 0` forever; only enforce strict increase when a counter is in use (either side non-zero)
- Do not accept a TOTP code without the `auth.lastTotpCounter` replay check, and keep the OTP comparison constant-time (`verifyTOTPWithCounter`)
- Do not verify a TOTP code with a bare `verifyTOTP` — that wrapper is GONE. It called `verifyTOTPWithCounter` and threw the counter away, which is the replay-protection signal, so an unused export sitting next to the correct one was a footgun with the more obvious name. `verifyTOTPWithCounter` is the only entry point
- Do not give `register/complete`, `add-passkey`, the callsign change, or the TOTP-reveal routes a path that skips `verifyAuthenticationResponse`/`verifyStepUpAssertion` — the TOTP seed must never be revealed without a fresh passkey step-up
- Do not vertically CENTRE the login form — centred, every step's different card height moved the brand and the card, and on a short phone iOS panned the page to lift a centred field above the keyboard. It is anchored at `clamp(1rem, 12vh, 7rem)` (`vh`: the large viewport, which a toolbar does not change), compact under 500px of height, over a FIXED, still background (the Ken Burns zoom read as the page moving)
- Do not mark a session expired on a 401 alone, and do not start a passkey ceremony from a background trigger — probe first, and require user activation
- Do not issue a session without the device's id where it is known (`issueSession`'s `deviceId`) — registering made a second row that signing out left alive
- Do not let a removal that did not reach the server (a session, a passkey) go unsaid
- Do not let a sign-in as a different account inherit this device's data — `dataOwner` decides, and the switch clears it
- Do not revoke a session before pushing — every sign-out path runs `confirmUnsyncedLoss` FIRST, while the session still works
- Do not leave a sign-out (or any action that awaits a network round trip before its first visible change) silent until the round trip returns — change its label on the TAP, and bound the wait (`flushBeforeSignOut(maxWaitMs)`)
- Do not let the device's own record of who is signed in run out, or delete itself: offline it is all there is
- Do not offer a passkey, or anything else the server holds a list of, where that list could not be read: "Unavailable"
- Do not drop a sign-out the server did not hear: `endServerSession` keeps it, and it is ended at the next connection
