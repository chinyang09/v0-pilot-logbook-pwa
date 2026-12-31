import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { getDB } from "@/lib/mongodb/client"
import { runAlerts } from "@/lib/alerts/server"

/**
 * One round of the notifications' clock, every five minutes from the gateway
 * Worker's own (`scheduled` in cloudflare-worker/worker.js), with the secret the
 * two already share. Fails closed without one.
 */
export const maxDuration = 60

function known(request: Request): boolean {
  const secret = Buffer.from(process.env.FR24_PROXY_SECRET || "")
  const given = Buffer.from(request.headers.get("x-lookup-secret") || "")
  return secret.length > 0 && secret.length === given.length && timingSafeEqual(secret, given)
}

export async function POST(request: Request) {
  if (!known(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return NextResponse.json(await runAlerts(await getDB(), Date.now()), { headers: { "Cache-Control": "no-store" } })
}
