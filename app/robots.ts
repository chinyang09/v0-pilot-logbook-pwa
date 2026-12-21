import type { MetadataRoute } from "next"

/**
 * A private logbook: nothing here is for a search engine. `/robots.txt`
 * answered the full stock 404 page before (Muse audit, Dec 2026).
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } }
}
