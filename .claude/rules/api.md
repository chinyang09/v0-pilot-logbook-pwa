---
paths:
  - "app/api/**"
---

# The routes, and who may call them

## API Routes

Server-side routes in `app/api/` follow Next.js App Router conventions with `route.ts` files exporting HTTP method handlers (`GET`, `POST`, `DELETE`).

Notable route groups:

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/api/lookup/<route>` | GET | Yes (session or `x-lookup-secret`) | The gateway Worker's normalized routes (`airport` — the timezone as the source gave it, blank on its position-only tiers), EDGE (`lib/lookup/client.ts`; Node code: `lookupFromEdge`) |
| `/api/lookup/aircraft/candidates?q=` | GET | Yes | Every aircraft the text could be, each marked `exact` — the Worker's `/search`, then `aircraft/flights` for a whole registration search did not list; `exact=1` for that registration or 404 |
| `/api/lookup/airport/candidates?q=` | GET | Yes | Every airport a partial code (or a name) could be — the Worker's `/search` |
| `/api/lookup/flight/suggest?number=&date=` | GET | Yes | A flight number on a UTC date: that day's schedule (`basis: "scheduled"`) or its usual times (`"usual"`); `out=HH:MM` picks between two the same day |
| `/api/lookup/flight/times?number=&date=&out=[&dep=&tz=&icao=]` | GET | Yes | That flight's OUT / OFF / ON / IN, status and aeroplane — recorded (the flight-status page, about three days back), else tracked OFF / ON with estimated OUT / IN (the flight-tracking page, about twelve) |
| `/api/lookup/flight/gates?number=&date=` | GET | Yes | That flight's gates, terminals and belt — the tracked flight, else the airport boards; "" until published |
| `/api/lookup/airline/{fleet,timetable}`, `/api/lookup/airport/delays` | GET | Yes | An airline's fleet by type; its flights from one airport to another with when each leaves; how late an airport is running |
| `/api/lookup-test/<route>` | GET | No (OFF in production unless `LOOKUP_TEST_ROUTE=1`; a preview is behind Vercel's deployment protection) | The operator's test door, EDGE: every `/api/lookup` route without the sign-in, plus the Worker's `/probe` (`probe?explore=1`) run from where the APP runs — never `/raw` |
| `/api/lookup/weather?ids=` | GET | Yes | METAR and TAF for up to 24 stations from the weather cache (MongoDB snapshot, refreshed on demand from aviationweather.gov's cache files) — Node |
| `/api/lookup/runways?ids=` | GET | Yes | Which runways up to 24 airports have, their lengths, thresholds, true headings, elevations — settled from the live source and OurAirports, one MongoDB document each; refreshes a week-old store after answering — Node |
| `/api/reference/runways` | GET | CRON_SECRET | The weekly refresh of the runway geometry: a conditional GET of OurAirports' file, only changed airports rewritten (`?force=1` reads it regardless) |
| `/api/lookup/alternates?path=&dests=&exclude=` | GET | Yes | The TAF aerodromes near each destination and along each leg, with their METAR / TAF from the weather snapshot — Node |
| `/api/lookup/pool/aircraft` | POST | No | The shared aircraft pool — enriched submissions, MongoDB (Node) |
| `/api/lookup/pool/airport` | POST | No | The shared airport pool — enriched submissions, MongoDB (Node) |
| `/api/submissions/aircraft` | POST | Yes | Submit custom aircraft for enrichment |
| `/api/submissions/airport` | POST | Yes | Submit custom airport for enrichment |
| `/api/enrichment/batch` | POST | CRON_SECRET (required) | Background enrichment of pending submissions; fails closed if `CRON_SECRET` is unset |
| `/api/timezone?lat=&lng=` | GET | No | Coordinate → IANA timezone via geo-tz |
| `/api/account/step-up` | GET | Yes | Issue a user-bound single-use WebAuthn challenge for step-up |
| `/api/account/totp/reveal` | POST | Yes (passkey step-up) | Reveal the TOTP seed + otpauth URI to re-add an authenticator |
| `/api/account/callsign` | PUT | Yes (passkey step-up **or** TOTP) | Change callsign |
| `/api/account/sessions` | GET/DELETE | Yes | List sessions (with device `userAgent`); revoke one (incl. current) or all |
| `/api/signatures` | GET/POST/DELETE | Yes | The pilot's links out for signature: make one (its secret is answered ONCE), list them, take one back, settle a flight left unsigned or decline its changes |
| `/api/alerts` | GET/POST/DELETE | Yes | This device's notifications: the key to register with, its push address (or a test sent to it), off |
| `/api/alerts/run` | POST | `x-lookup-secret` | One round of the notifications' clock, from the gateway Worker every five minutes |
| `/api/sign` | POST | The link's secret + staff number, in the body | The signer's end: open a link, sign its flights, with changes or without, or leave one unsigned. No account, no cookie read |
| `/api/feedback` | GET/POST/PATCH | Yes | In-app feedback: POST files a report (idempotent on the device's id), GET lists the pilot's own, PATCH adds a follow-up or marks done / reopens |

## Things to avoid

- Do not take an API route as working because it answers 200: ask the BUILT app, and a preview after it, for an answer known beforehand (`/api/timezone?lat=1.36&lng=103.99` is Asia/Singapore)
