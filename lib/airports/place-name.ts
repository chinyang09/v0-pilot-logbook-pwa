import { countryName } from "@/lib/utils/country-name"

/**
 * What a pilot, and anyone at home, calls the place an airport serves.
 *
 * The airport database's `city` is the municipality the field stands in:
 * "Xianyang" for Xi'an, "Duong Dong" for Phu Quoc, "Angeles City" for Clark,
 * "Denpasar-Bali Island". It was drawn as it stood under each code on the
 * Flight Deck, in the roster sent home and in the month ahead (Dec 2026). The
 * airport's own `name` is still the database's everywhere an airport is named.
 */
const KNOWN: Record<string, string> = {
  LGKR: "Corfu",
  LGRP: "Rhodes",
  RJCC: "Sapporo",
  ROAH: "Okinawa",
  RPLC: "Clark",
  RPVE: "Boracay",
  RPVM: "Cebu",
  VMMC: "Macau",
  VOTR: "Tiruchirappalli",
  VTSM: "Koh Samui",
  VVPQ: "Phu Quoc",
  WAAA: "Makassar",
  WADD: "Bali",
  WMKC: "Kota Bharu",
  WMKJ: "Johor Bahru",
  ZLXY: "Xi'an",
}

/** Other names a place is asked for by. */
const ALSO: Record<string, string> = {
  VABB: "Bombay",
  VHHH: "Chek Lap Kok",
  VOMM: "Madras",
  VOTR: "Trichy",
  VVTS: "Saigon",
  VYYY: "Rangoon",
  WAHQ: "Solo",
  WMKK: "KLIA",
  WMKP: "Penang",
}

/** The names a pilot may type that the database does not carry for this airport ("Okinawa", "Trichy"). */
export function otherNames(icao: string): string[] {
  return [KNOWN[icao], ALSO[icao]].filter((n): n is string => !!n)
}

export function placeName(icao: string, city?: string | null, name?: string | null): string {
  const known = KNOWN[icao]
  if (known) return known
  let place = (city ?? "").trim().replace(/-[^-]*Island$/, "")
  // "Davao City", "Kaohsiung City", "Santorini Island", "Batam Island": the
  // word is the register's. Ho Chi Minh City's is its name.
  if (/^R[CP]/.test(icao)) place = place.replace(/ City$/, "")
  if (/^(LG|WI)/.test(icao)) place = place.replace(/ Island$/, "")
  return place || name || icao
}

/** "Medan, Indonesia" — a list's second line: the place where one is known, and the country by its name, said once ("Singapore"). */
export function placeLine(icao: string, city?: string | null, country?: string | null): string {
  const place = city?.trim() ? placeName(icao, city) : ""
  const land = countryName(country) || (country ?? "")
  return [...new Set([place, land].filter(Boolean))].join(", ")
}
