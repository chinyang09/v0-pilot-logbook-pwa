import { NextResponse } from "next/server"
import { assertSameOrigin, validateSession } from "@/lib/auth/server/session"
import { getDB } from "@/lib/mongodb/client"
import { addSubscription, dropSubscriptions, isWatching, notify, publicKey } from "@/lib/alerts/server"

/**
 * This device's notifications. GET answers the key it registers with and,
 * given the device, whether it is being watched for; POST
 * registers its push address, or (`test: true`) sends one to it; DELETE takes
 * it off.
 */

export const maxDuration = 30
const headers = { "Cache-Control": "no-store" }

async function signedIn(request: Request) {
  if (!assertSameOrigin(request)) return { error: NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 }) }
  const session = await validateSession().catch(() => undefined)
  if (session === undefined) return { error: NextResponse.json({ error: "Session store unavailable" }, { status: 503 }) }
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  return { userId: session.userId, db: await getDB() }
}

export async function GET(request: Request) {
  const { error, userId, db } = await signedIn(request)
  if (error) return error
  const device = new URL(request.url).searchParams.get("device")
  if (device) return NextResponse.json({ watching: await isWatching(db, userId, device, Date.now()) }, { headers })
  return NextResponse.json({ key: await publicKey(db) }, { headers })
}

export async function POST(request: Request) {
  const { error, userId, db } = await signedIn(request)
  if (error) return error
  const body = (await request.json().catch(() => null)) as { deviceId?: unknown; subscription?: unknown; declarative?: unknown; test?: unknown } | null
  const deviceId = typeof body?.deviceId === "string" ? body.deviceId : ""
  if (body?.test === true) {
    const sent = deviceId ? await notify(db, userId, { title: "Test", body: "Notifications reach this device." }, "test", { deviceId }) : 0
    return NextResponse.json({ sent }, { headers })
  }
  if (!(await addSubscription(db, userId, deviceId, body?.subscription, body?.declarative === true))) return NextResponse.json({ error: "Not registered" }, { status: 400, headers })
  return NextResponse.json({ ok: true }, { headers })
}

export async function DELETE(request: Request) {
  const { error, userId, db } = await signedIn(request)
  if (error) return error
  const deviceId = new URL(request.url).searchParams.get("device") ?? ""
  if (!deviceId) return NextResponse.json({ error: "Invalid request" }, { status: 400, headers })
  await dropSubscriptions(db, userId, deviceId)
  return NextResponse.json({ ok: true }, { headers })
}
