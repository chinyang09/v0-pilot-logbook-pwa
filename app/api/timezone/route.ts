/**
 * Timezone lookup from coordinates via geo-tz
 *
 * GET /api/timezone?lat=1.3644&lng=103.9915
 */

import { NextResponse } from "next/server"
import { find } from "geo-tz/all"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const lat = parseFloat(searchParams.get("lat") || "")
  const lng = parseFloat(searchParams.get("lng") || "")

  if (isNaN(lat) || isNaN(lng)) {
    return NextResponse.json({ tz: "" })
  }

  try {
    const tz = find(lat, lng)[0] || ""
    // A place keeps its zone; "nothing found" is not worth keeping.
    return NextResponse.json({ tz }, tz ? { headers: { "Cache-Control": "public, max-age=86400, s-maxage=2592000" } } : undefined)
  } catch (error) {
    console.error("[Timezone] Lookup failed:", error)
    return NextResponse.json({ tz: "" })
  }
}
