# CLAUDE.md — guide to the OOOI Pilot Logbook

**OOOI** is a professional pilot's logbook as a Progressive Web App, named after
the four times of a flight: Out, Off, On, In. It works with no signal, syncs
between the pilot's phone and iPad, and is used on every duty. What it says about
hours, rest and duty is acted on.

Deployed on **Vercel** from `main` (a preview per branch).

## How this guide is laid out

This file is what holds everywhere. What holds in ONE area is in
`.claude/rules/`, a file an area, loaded by itself when a file it names is
opened (`paths:` at its top).

- **Opened, not searched.** A rule file does not load for a file you only
  grepped, or changed with `sed`. Before changing an area that way, read its
  file from the table below.
- **A new rule goes in its area's file**, in the same change as the code, and a
  line the change makes untrue is corrected there. It comes here only if it
  holds everywhere. Keep this file under 200 lines and each of those under
  40,000 characters; a new one is added to the table
  (`scripts/__tests__/guide.test.ts` checks all of it, and that no `paths:` has
  gone stale).
- 'See "…"' names a heading: `grep -rn` it in `.claude/rules/`. Write a route
  group in `paths:` as `app/?app?/…`: brackets may be read as a pattern.
- `docs/history/` is what was measured, fixed and turned down, read on purpose:
  `performance.md` before performance work, `fdp-fixes.md`, `open-items.md`.

| | File in `.claude/rules/` | What it holds |
|---|---|---|
| The record | `sync.md` | Sync: the protocol, field-level edits, the stored shape, the triggers |
|  | `data.md` | The databases, the stores, deleting and keeping, backup and import undo |
|  | `auth.md` | Signing in, sessions, passkeys, signing out |
|  | `imports.md` | The company's two reports: matching, asking, what a new roster changes |
|  | `logten.md` | The LogTen Pro migration |
|  | `logbook-rules.md` | What a flight's hours are, who flew it, and what looks wrong in one |
|  | `flight-times.md` | Which day and clock a flight's times are on, tracked times, retimes, how long it takes |
|  | `flight-form.md` | The flight form: its order, its saving, entering things by hand, deriving a flight |
|  | `ocr.md` | Times read from a photo: the engine, the two layouts, the check |
|  | `signing.md` | A captain's signature, in person and by link |
| The duty | `duties.md` | Duties other than a plain flight: divert, cancel, discretion, backup, leave, the Legality Check |
|  | `fdp-regulation.md` | The Fifth and First Schedules as code: FDP, rest, standby, circadian, acclimatisation |
|  | `fdp-page.md` | The FDP page: one timeline, read at one pointer |
|  | `duty-status.md` | The pilot's status: duty phase, requirements, the verdict |
| The Flight Deck | `flight-deck.md` | The Flight Deck: what it answers, dark cockpit, standbys, delays |
|  | `flight-deck-tiles.md` | The Flight Deck's tiles: what each shows, and how it changes with its size |
|  | `flight-deck-airport.md` | The Flight Deck's airport tile and card |
|  | `flight-deck-grid.md` | The Flight Deck's home-screen grid and arranging it |
|  | `flight-deck-timeline.md` | The Flight Deck's timeline and its pointer |
|  | `flight-deck-cards.md` | A tile opened into its card: the shell, the morph, where it goes |
|  | `alerts.md` | Notifications: the aircraft not landed, documents, the backup |
| The brief and the world | `briefing-package.md` | The company's briefing PDF: reading it, NOTAMs, what matters, what is shut |
|  | `brief-pages.md` | The brief's five pages, preparing ahead, frequencies and the pilot's notes |
|  | `online-lookup.md` | Online lookups: the gateway Worker, the one door, flights, gates, airlines, fleets |
|  | `reference-data.md` | Aircraft and airport reference data, codes that moved, enrichment, their pages |
|  | `weather-runways.md` | METAR, TAF, SIGMETs, alternates, runways and which is in use |
| Pages | `logbook-list.md` | The logbook's list: one card height, duties in it, search, the card's gestures |
|  | `calendar.md` | The month calendar, its panel, and the list it pushes |
|  | `summary.md` | The Summary, the career's totals, what is shared, printed and exported |
|  | `settings-display.md` | Settings, the two clocks, how a day, a time and a code are written |
|  | `feedback.md` | In-app feedback |
| The app itself | `shell.md` | The app's frame: band, sheet, split panels, header, titles, safe areas |
|  | `header.md` | The header: its leading button, controls, search, and the large title that docks into it |
|  | `nav-motion.md` | The tab bar, the sidebar, and the rules of motion |
|  | `keep-alive.md` | Pages kept mounted, the detail panel, Back, page transitions, first load |
|  | `ui.md` | How things look and are pressed: tiles, actions, menus, swipes, words |
|  | `swipe-rows.md` | Swipe-to-reveal rows, and deleting in one tap |
|  | `accessibility.md` | Readable, reachable, pressed: contrast, focus, targets, keys, vibration |
|  | `performance.md` | What keeps it smooth: renders, layout reads, gestures, lists |
|  | `theme.md` | Palettes, generated |
|  | `pwa.md` | Offline, the service worker, updates, install |
|  | `build.md` | The build, dependencies, lint, environment |
|  | `api.md` | The routes, and who may call them |
|  | `testing.md` | What the tests cover, and how to write one |

## Commands

```bash
pnpm dev          # Start dev server (Next.js with Webpack)
pnpm build        # Production build (checks types; 8GB heap for OCR models)
pnpm typecheck    # tsc, no output
pnpm lint:ci      # ESLint, failing past the warnings there already are
pnpm test         # Run the Vitest suite once
pnpm test:e2e     # The built app in a browser (`pnpm build` first)
pnpm start        # Run production server
```

**pnpm only.** Vercel deploys with `frozen-lockfile`: `npm install` leaves
`pnpm-lock.yaml` behind and the build fails. `pnpm add <package>`, `-D` for dev.

Types, lint, the tests and the browser tests run on every pull request
(`.github/workflows/checks.yml`). Red there is red here: fix it before handing
the PR over.

## Pull requests — always

**Every push to a working branch gets a pull request** (the owner, Dec 2026:
"can we always do a pull request"). After pushing, open one against `main`
if the branch has none open, or let the push update the open one; a branch
whose PR has merged gets a NEW one for the commits since. The owner does not
need to ask each time — this line is the standing request.

**Open it and leave it — do not watch it** (the owner, Dec 2026: "Do not
initiate to track PR, just create PR will do"): no PR-activity subscription
and no scheduled check-ins after opening one, unless the owner asks for it.

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript 5 strict, bundled by Webpack (not Turbopack) |
| Styling | Tailwind CSS v4, OKLch; shadcn/ui on Radix; Lucide icons; Inter, served by the app |
| On the device | Dexie (IndexedDB), SWR over it, a service worker; forms are hooks of our own |
| On the server | Next route handlers, MongoDB 6, a Cloudflare Worker for the live flight source |
| Auth | WebAuthn passkeys + TOTP |
| Photos | PP-OCRv4 models on ONNX Runtime, our own pipeline (`lib/ocr/engine/`) |
| Charts | Hand-drawn SVG/DOM — no chart library |

## Where things are

| | |
|---|---|
| `app/(app)/` | the signed-in pages; beside it `app/(auth)/login`, `app/sign` for a captain with no account, `app/api/` |
| `components/` | `dashboard/flight/` the Flight Deck, `flight-form/` the form, `nav/` the tab bar and sidebar, `briefing/`, `roster/` (FDP page, duties), `import/`, `settings/`, `signing/`, `ui/` what everything is built of |
| `hooks/` | `data/` reads the device's database through SWR; the rest is the app's own machinery |
| `lib/` | the logic, most of it plain functions with tests in `__tests__/` beside them: `db/` stores, `sync/`, `briefing/`, `lookup/`, `runways/`, `weather/`, `ocr/`, `signing/`, `alerts/`, `utils/` — with `utils/roster/` (FDP, rest, imports, the roster) and `utils/dashboard/` |
| `types/`, `public/` | entity types; `sw.js`, the bundled airports, airlines and types, the OCR models |

The root layout, `lib/db/user-db.ts` (a schema change is a migration),
`lib/sync/sync-service.ts`, `public/sw.js` and `lib/mongodb/client.ts` reach
everything: change them slowly.

## What holds everywhere

**The pilot's record**

- Nothing is changed unasked and unsaid. What a report, a lookup, a photo or a
  launch would write over is asked about or shown (the owner: "It is important
  to not silently change info"). A signed or locked flight is never written by
  anything automatic.
- Every record is written through its store (`lib/db/stores/`), which queues it
  for sync in the same transaction. Deleting is one tap, soft, with an Undo.
- A flight's figures are never made up: an estimate says it is one, a source
  that did not answer is "unavailable", never "none".
- One source per fact; no fallback that has been measured wrong.
- Regulation and manual figures come from the document itself, read; where it
  could not be read, say so.

**What a pilot reads**

- Dark cockpit: what is fine is not lit. Amber is attention, red is action, and
  the colour is on the reason.
- Few words. A helper line only for a figure, a warning, or why something is
  missing.
- Two clocks, UTC and home base's (SGT), never the phone's own
  (`lib/utils/home-clock.ts`). Times go through `formatInstant` / `shownClock`,
  days through `formatDay` / `shownDay`, airports through `useAirportCode`:
  the pilot's settings decide.
- Labels in Title Case, routes with an en dash (WSSS–WIII), "…" not "...".

**How it looks and moves**

- Flat tiles on a flat ground, no glass. Build from `components/ui/`; what is
  pressed is a capsule or a circle, what is read is a rounded rectangle.
- Nothing is a spring, and only `transform` and `opacity` move
  (`lib/motion.ts`).
- Look at a change on a phone (360px and 317px wide, and sideways), on an iPad
  both ways, and in both themes.

## Naming

Components and types in PascalCase, functions and hooks in camelCase
(`useFlights`), constants in SCREAMING_SNAKE_CASE; every file in kebab-case
(`flight-list.tsx`, `use-db.ts`), a store `.store.ts`, types `.types.ts`. Import
through `@/…`, not up through `../..`.

## Things to avoid everywhere

- Do not commit `.env` files or MongoDB credentials
- Do not use `npm install` or `npm add` — always use `pnpm` to keep `pnpm-lock.yaml` in sync (Vercel uses frozen-lockfile)
- Do not expose FR24 as the data source in UI — the user explicitly requires online lookups to be transparent (no "Online Results" labels, no Globe icons, no "FlightRadar24" branding)
- Do not add a rule, material or layout that only one engine gets — iOS and Android must render the app identically. In particular do not reintroduce `@supports (-webkit-touch-callout: none)`, the WebKit-only sniff: it silently made Android's date fields shorter and its focused fields slower to take a tap. A vendor-prefixed property paired with the standard one, or inert elsewhere, is fine. The sole exception is the PWA install prompt, where the OS flow itself differs
- Do not ship a setting, a menu item or a choice nothing reads — grep for its reader before adding or keeping one; what the app does not let the pilot choose is SAID (Company Rules › Regulation), not offered
- Do not put a JS spring (framer `type: "spring"`, a damped oscillator, a rAF physics loop) on any motion — use the tweens and curves in `lib/motion.ts` (`SPRING` / `EXIT` / `POP_SPRING` are tweens, `PANEL_*`, `TAP_*`, `EXIT_MS`), or the matching CSS variables
- Do not animate a layout or paint property (`width`, `height`, `top`, `left`, `margin`, `box-shadow`, `border-radius`, `filter`, `backdrop-filter`) — `transform` and `opacity` only; a bar is `scaleX`, a lift is a shadow layer's opacity, a height is set at once, and anything the sidebar pushes moves with `usePushShift`. The documented shape reveals (Motion rules) are the only exceptions
- Do not let anything automatic (a repair, an enrichment, an import, a lookup) write a signed or locked flight, or leave the form editable over one — `SealBar`'s Unlock / Edit is the pilot's own act
- Do not store a date or time in anything but UTC, or give `ScheduleEntry.timeReference` another value — convert where a report is read, and add its clock to `utc-storage.test.ts`
- Do not add a helper line that explains a label, a control or a calculation — only a figure, a warning, or why something is missing; and do not describe a settings section in its row, show what it is set to
