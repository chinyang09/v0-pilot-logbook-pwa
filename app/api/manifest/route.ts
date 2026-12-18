import { cookies } from "next/headers"
import { BAR_COOKIE } from "@/lib/theme/apply"
import { barColourOf, buildManifest } from "@/lib/pwa/manifest"

// Served at /manifest.json (next.config.mjs rewrites). Per device: the colours
// follow the theme on screen (lib/pwa/manifest.ts).
export const dynamic = "force-dynamic"

export async function GET() {
  const jar = await cookies()
  const body = buildManifest(barColourOf(jar.get(BAR_COOKIE)?.value))
  return new Response(JSON.stringify(body), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "private, no-cache",
      Vary: "Cookie",
    },
  })
}
