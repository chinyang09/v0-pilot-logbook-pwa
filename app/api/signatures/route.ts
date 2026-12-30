import { NextResponse } from "next/server"
import { assertSameOrigin, validateSession } from "@/lib/auth/server/session"
import { getMongoClient } from "@/lib/mongodb/client"
import { cancelSignRequest, createSignRequest, listSignRequests, settleFlight } from "@/lib/signing/server"
import { SYNC_DB } from "@/lib/sync/server/engine"

/**
 * The links a signed-in pilot has out for signature. POST makes one and answers
 * with its secret, ONCE; GET lists them as they stand; DELETE takes one back,
 * or (`flight=`) settles one flight that came back on it: a note done with, an amendment declined.
 */

const headers = { "Cache-Control": "no-store" }

async function signedIn(request: Request) {
  if (!assertSameOrigin(request)) return { error: NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 }) }
  const session = await validateSession().catch(() => undefined)
  if (session === undefined) return { error: NextResponse.json({ error: "Session store unavailable" }, { status: 503 }) }
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  const client = await getMongoClient()
  return { session, client, db: client.db(SYNC_DB) }
}

export async function GET(request: Request) {
  const { error, session, db } = await signedIn(request)
  if (error) return error
  return NextResponse.json({ requests: await listSignRequests(db, session.userId) }, { headers })
}

export async function POST(request: Request) {
  const { error, session, client, db } = await signedIn(request)
  if (error) return error
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const made = await createSignRequest(client, db, session, body ?? {})
  if ("error" in made) return NextResponse.json(made, { status: 400, headers })
  return NextResponse.json(made, { headers })
}

export async function DELETE(request: Request) {
  const { error, session, db } = await signedIn(request)
  if (error) return error
  const params = new URL(request.url).searchParams
  const id = params.get("id") ?? ""
  const flight = params.get("flight")
  if (!/^[a-z0-9]{8,64}$/.test(id)) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  if (flight) await settleFlight(db, session.userId, id, flight)
  else await cancelSignRequest(db, session.userId, id)
  return NextResponse.json({ ok: true }, { headers })
}
