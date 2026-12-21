import { type NextRequest, NextResponse } from "next/server"
import { getDB } from "@/lib/mongodb"
import { verifyTOTPWithCounter } from "@/lib/auth/server/totp"
import type { User } from "@/lib/auth/types"
import { issueSession, setSessionCookie } from "@/lib/auth/server/session"

/**
 * POST /api/auth/register/complete-totp — finish a registration with the
 * AUTHENTICATOR APP ALONE, for a device that cannot make a passkey (an older
 * phone, a shared iPad): before this, such a pilot could not make an account
 * at all (the audit, 21 Dec 2026). A passkey can be added later from Account.
 *
 * The same bar as signing in by callsign and code, which the app already
 * accepts: the code proves the pilot holds the secret the server issued for
 * THIS ceremony. Everything about the account — id, callsign, secret — is read
 * from the server-issued challenge, never from the client, as in
 * `register/complete`. The challenge is consumed only once the code is right,
 * so a mistyped code can be tried again inside its ten minutes; the accepted
 * time-step is stored as `lastTotpCounter`, so the same code cannot then sign
 * in a second time.
 */
export async function POST(request: NextRequest) {
  try {
    const { challenge, code, deviceId } = await request.json()
    if (typeof challenge !== "string" || !challenge || typeof code !== "string" || !code) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const db = await getDB()
    const challenges = db.collection<{ _id: string; [key: string]: unknown }>("challenges")
    const doc = await challenges.findOne({ _id: challenge, type: "registration", expiresAt: { $gt: new Date() } })
    if (!doc) {
      return NextResponse.json({ error: "Challenge expired or invalid" }, { status: 400 })
    }

    const userId = doc.userId as string | undefined
    const totpSecret = doc.totpSecret as string | undefined
    const callsign = doc.callsign as string | undefined
    if (!userId || !totpSecret || !callsign) {
      return NextResponse.json({ error: "Challenge missing registration context" }, { status: 400 })
    }

    const { valid, counter } = await verifyTOTPWithCounter(totpSecret, code)
    if (!valid) {
      return NextResponse.json({ error: "Invalid verification code" }, { status: 401 })
    }

    // Single use from here: a second request with the same challenge finds nothing.
    const consumed = await challenges.findOneAndDelete({ _id: challenge, type: "registration" })
    if (!consumed) {
      return NextResponse.json({ error: "Challenge expired or invalid" }, { status: 400 })
    }

    const searchKey = (doc.searchKey as string | undefined) || callsign.toLowerCase().replace(/\s+/g, "")
    const existing = await db.collection<User>("users").findOne({ "identity.searchKey": searchKey })
    if (existing) {
      return NextResponse.json({ error: "This callsign is already taken" }, { status: 409 })
    }

    const now = Date.now()
    const user: User = {
      _id: userId,
      identity: { callsign, searchKey },
      auth: {
        totpSecret,
        totpEnabled: true,
        passkeys: [],
        lastTotpCounter: counter,
      },
      createdAt: now,
      updatedAt: now,
    }
    try {
      await db.collection<User>("users").insertOne(user)
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        return NextResponse.json({ error: "This callsign is already taken" }, { status: 409 })
      }
      throw err
    }

    const { token: sessionId, expiresAt } = await issueSession(db, {
      userId,
      callsign,
      ...(typeof deviceId === "string" && deviceId ? { deviceId } : {}),
      userAgent: request.headers.get("user-agent") || undefined,
    })
    await setSessionCookie(sessionId)

    return NextResponse.json({
      success: true,
      user: { id: userId, callsign },
      // The expiry for the client's mirror — never the token (the HttpOnly cookie's secret).
      session: { expiresAt: expiresAt.getTime() },
    })
  } catch (error) {
    console.error("Registration (authenticator only) error:", error)
    return NextResponse.json({ error: "Registration failed" }, { status: 500 })
  }
}
