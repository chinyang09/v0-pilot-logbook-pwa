# OOOI — Pilot Logbook

A professional pilot logbook that works offline and syncs between devices. It is a Progressive Web App, named after the four times that make up every flight: **Out, Off, On, In**.

## What it does

- **Logbook** — every flight with its OOOI times, crew, aircraft and the hours by role (PIC, P2, PIC U/S …). Block, flight and night time are worked out from the times and the airports, as the chosen authority's rules (CAAS, FAA) name them. Every device keeps the whole logbook and works without a connection.
- **Flight Deck** — a home screen of widgets read along a scrollable timeline of your duties:
  - duty and FDP against the regulation's own limits;
  - the flight and its crew, gates and aeroplane;
  - each airport's live weather and runways in use;
  - currencies;
  - the rolling duty and flight limits.
- **Flight time limitations** — the Fifth Schedule (Air Navigation 121 Regulations) worked clause by clause: FDP maxima, rest, the window of circadian low, standby, days off, and the commander's discretion recorded where it was used. A duty checked on the phone goes onto the roster from the same screen. Each limit can be checked at any point in time, and a duty crewing asks for can be tried on the roster before saying yes (Legality Check).
- **Imports**:
  - the company's schedule and crew logbook reports (PDF/CSV), matched against what you already logged;
  - LogTen Pro exports;
  - briefing packages (OFP, NOTAMs), laid out in MCDU order.
- **Camera OCR** — reads OOOI times from a photo of the MCDU or the EFB, on the device.
- **Sync** — offline first in IndexedDB, synced per field to MongoDB, signed in with passkeys and TOTP.

## Tech

| | |
|---|---|
| App | Next.js 16 (App Router, Webpack), React 19, TypeScript |
| UI | Tailwind CSS v4, shadcn/ui, Radix, Lucide |
| Data | Dexie (IndexedDB) on the device, MongoDB on the server |
| Auth | WebAuthn passkeys + TOTP |
| OCR | PP-OCRv4 on ONNX Runtime (device and server) |
| Tests | Vitest |

## Getting started

This project uses **pnpm** (the Vercel build installs with a frozen lockfile).

```bash
pnpm install
echo 'MONGODB_URI=…' > .env.local
pnpm dev                     # http://localhost:3000
```

| Command | |
|---|---|
| `pnpm dev` | development server |
| `pnpm build` | production build |
| `pnpm start` | serve the production build |
| `pnpm test` | the Vitest suite |
| `pnpm test:e2e` | the built app in a browser (after `pnpm build`) |
| `pnpm typecheck` | the types |
| `pnpm lint` | ESLint |

All of them run on every pull request (`.github/workflows/checks.yml`).

### Environment

| Variable | |
|---|---|
| `MONGODB_URI` | MongoDB connection string (required) |
| `FR24_PROXY_URL`, `FR24_PROXY_SECRET` | the lookup gateway (online aircraft, airport and flight lookups) |
| `CRON_SECRET` | the scheduled enrichment and reference-data jobs |

## Deployment

Pushes to `main` deploy to Vercel. Every other branch gets a preview deployment.

## For contributors

`CLAUDE.md` is the guide: what holds everywhere, and a table of the files in `.claude/rules/`, one an area — the sync protocol, the regulation as implemented, each page, and the rules that keep the app fast and consistent. `docs/history/` is what was measured and turned down. Read the area's file before changing anything substantial.
