import { NextResponse } from "next/server"
import { assertSameOrigin } from "@/lib/auth/server/session"
import { getMongoClient } from "@/lib/mongodb/client"
import { openSignRequest, submitSignRequest } from "@/lib/signing/server"
import { SYNC_DB } from "@/lib/sync/server/engine"

/**
 * The signer's end of a link: NO account, no cookie read. Everything turns on
 * the link's secret and their staff number, both in the body of each request
 * (never in a URL), and reaches only the flights that link was made for.
 */

/** A signature is some tens of KB; nothing the page sends is near this. */
const MAX_BODY = 1_000_000
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" }

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 })
  const text = await request.text().catch(() => "")
  if (text.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 })
  let body: Record<string, unknown> | null = null
  try {
    body = JSON.parse(text)
  } catch {}
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  try {
    const client = await getMongoClient()
    const db = client.db(SYNC_DB)
    const answer = body.action === "submit" ? await submitSignRequest(client, db, body, request.headers.get("user-agent") ?? "") : await openSignRequest(db, body)
    return NextResponse.json(answer, { headers })
  } catch (error) {
    console.error("[Signing] request failed:", error)
    return NextResponse.json({ error: "Couldn't be saved. Try again." }, { status: 503, headers })
  }
}
