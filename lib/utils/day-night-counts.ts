/** Day and night takeoffs or landings as the card's chips write them: "1D", "1D / 2N". */
export function dayNight(day?: number, night?: number): string {
  return [day ? `${day}D` : "", night ? `${night}N` : ""].filter(Boolean).join(" / ") || "—"
}
