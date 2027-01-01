import { NextResponse } from "next/server"
import { assertSameOrigin, validateSession } from "@/lib/auth/server/session"
import { getMongoClient } from "@/lib/mongodb/client"
import { listConflicts, settleConflicts } from "@/lib/sync/server/conflicts"
import { SYNC_DB } from "@/lib/sync/server/engine"

/** What lost when two devices changed the same field: GET lists it, POST says it has been dealt with. */

const headers = { "Cache-Control": "no-store" }

async function signedIn(request: Request) {
  if (!assertSameOrigin(request)) return { error: NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 }) }
  const session = await validateSession().catch(() => undefined)
  if (session === undefined) return { error: NextResponse.json({ error: "Session store unavailable" }, { status: 503 }) }
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  return { session, db: (await getMongoClient()).db(SYNC_DB) }
}

export async function GET(request: Request) {
  const { error, session, db } = await signedIn(request)
  if (error) return error
  return NextResponse.json({ conflicts: await listConflicts(db, session.userId) }, { headers })
}

export async function POST(request: Request) {
  const { error, session, db } = await signedIn(request)
  if (error) return error
  const body = (await request.json().catch(() => null)) as { ids?: unknown; settled?: unknown } | null
  if (!Array.isArray(body?.ids)) return NextResponse.json({ error: "ids required" }, { status: 400, headers })
  await settleConflicts(db, session.userId, body.ids, body.settled !== false)
  return NextResponse.json({ ok: true }, { headers })
}
