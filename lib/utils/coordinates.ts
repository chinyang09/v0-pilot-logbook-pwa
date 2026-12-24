/**
 * A position as the pilot reads one — Settings › Display › Coordinate Format,
 * which nothing read until Dec 2026: the airport page always wrote decimals.
 */
export function formatCoordinates(lat: number, lon: number, format: "decimal" | "dms" | undefined): string {
  if (format !== "dms") return `${lat.toFixed(4)}, ${lon.toFixed(4)}`
  return `${dms(lat, "N", "S")} ${dms(lon, "E", "W")}`
}

function dms(value: number, positive: string, negative: string): string {
  // Rounded as whole seconds first, so 59.7″ carries into the minute.
  const total = Math.round(Math.abs(value) * 3600)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${Math.floor(total / 3600)}°${pad(Math.floor((total % 3600) / 60))}'${pad(total % 60)}"${value < 0 ? negative : positive}`
}
