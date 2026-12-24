/** A country's English name from its two-letter code ("ID" → "Indonesia"); "" when it is not one. */
let names: Intl.DisplayNames | null = null

export function countryName(code: string | null | undefined): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return ""
  names ??= new Intl.DisplayNames("en", { type: "region", fallback: "none" })
  return names.of(code.toUpperCase()) ?? ""
}
