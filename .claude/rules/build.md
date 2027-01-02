---
paths:
  - "next.config.mjs"
  - "package.json"
  - "pnpm-lock.yaml"
  - "eslint.config.mjs"
  - "tsconfig.json"
  - "vercel.json"
  - "patches/**"
  - ".github/**"
  - "app/layout.tsx"
---

# The build, dependencies, lint, environment

## Configuration Notes

- **Webpack** is used explicitly (`--webpack` flag), not Turbopack
- **A type error FAILS the build** (since Jan 2027; it was ignored): about 20 s of the build, 3.5 GB at its most, under the 8 a deploy has
- **Nothing in the ROOT layout imports from `@/lib/db`** (or `@/hooks/data`): that file re-exports every store, and the stores bring the briefing reader, the FDP rules and the flight checks. The sign-in page and a signer's page were downloading them, 47 KB compressed of 281. `lib/db/init.ts` opens and clears the databases; import the one store you read
- **No dependency is pinned to `latest`**: any `pnpm add` would have moved swr, next-themes and two Radix packages unasked
- **Lint never runs in the build** — Next 16 dropped the `eslint` key and the build step with it; it runs on every pull request (`lint:ci`), never in a deploy
- **Next 16.5.3** (27 Dec 2026, from 16.0.10: 103 known holes in the packages down to 19: a zip reader only an install script uses, an XML reader of a cloud sign-in never loaded, and the MongoDB driver, where a forged DNS answer could redirect a `mongodb+srv` connection until driver 7.8). `next dev` would write an `AGENTS.md` into the project: `agentRules` and `experimental.agentUpgrade` are off. The build says the EDGE runtime is deprecated: the lookup door stays on it, because the live flight source challenges calls made from Node (see the gateway)
- **A package that opens a file beside its own code is EXTERNAL, and the file named in `outputFileTracingIncludes`** (30 Dec 2026): geo-tz, bundled, looked for its zone data in the build's folder, so `/api/timezone`, an added airport's and the nightly job's timezone were "" for every zone with a border in it, on every deploy and unsaid (the device fell back to the nearest airport's). It is `geo-tz/all`: the default set merges zones alike since 1970, and Bangkok was "Asia/Jakarta"
- **An upgrade of Next is tried on the live harness first** (`scripts/sync-live-test/`, a real MongoDB, signed in), and with the service worker both ways, old build to new and back: every page stored again, one reload in the first second and none on a tab, every page opened offline
- **8GB heap** allocated for builds due to OCR model processing
- **shadcn/ui** uses the New York style with CSS variables and RSC support
- **Tailwind CSS v4** via `@tailwindcss/postcss` PostCSS plugin
- **Dark mode** is class-based via `next-themes`
- **`console.log`/`console.debug` are stripped from production bundles**
  (`compiler.removeConsole`, keeping `error`/`warn`) — don't rely on `console.log`
  side effects, and use `console.error`/`console.warn` for anything that must
  surface in production
- **The client router never refetches a page within its life**
  (`experimental.staleTimes`: dynamic a day, static 30 days). Every page is a
  client-rendered shell whose server payload is fixed per build; a new build
  arrives by a reload. Do not lower these — at the defaults a tab switch after
  five minutes waited on the server
- **FDP pipeline results are memoized at module level** (`hooks/data/use-fdp-data.ts`
  → `computeFDPResult`): the dashboard isn't keep-alive, so its `useMemo` dies on
  every navigation — the module cache makes re-mounts a cache hit. It is keyed
  on the INPUT ARRAYS' identity (SWR keeps an array while its content is
  deep-equal, so identity is "did anything change") + the tz entries + a
  5-minute bucket. It was the row count and the LARGEST `updatedAt`, which a
  row pulled with an older clock — or any edit while some row carried a later
  stamp — left unchanged: a new flight drew no duty bar until a restart (the
  owner's report). Keep heavy computation + the cache write in that plain
  module function, not in the hook (render purity).
  **Anything "as of now" in that result is as of when it RAN**, and it runs
  again only when the data changes — so the dashboard does not read
  `restUntilLegal` from it: `usePilotStatus` calls `calculateRestUntilLegal`
  at its own minute clock. Cached, a pilot who stamped IN before the duty's
  debrief had rest counted from the duty BEFORE for the rest of the day (the
  owner's 18 Nov 26 report). A new "now" figure on the dashboard is computed
  there too, never read off the cached result. And a duty becomes the one rested FROM at its
  last ON-BLOCKS once every sector has flown (`partFlown` duties wait for the
  debrief): waiting for the debrief left the post-flight half hour reading
  "Duty complete" over 41 hours of rest from the duty before
- **Fonts**: **Inter is the single app typeface** (sans + numbers), SERVED BY
  THE APP (Muse audit, Dec 2026): Google's v21 subsets, same unicode ranges, in
  `public/fonts/inter/` (`inter-v21-*.woff2`, OFL beside them), declared by
  `@font-face` at the top of `globals.css`, the Latin face preloaded in
  `app/layout.tsx` and precached by the worker. The family is still named
  "Inter" — canvas text measurement names it (`lib/utils/text-fit.ts`), which
  is why it is not `next/font` (that renames the family). A new version is new
  file names (`/fonts/*` is cached for a year). `--font-sans` and `--font-mono` both
  point to Inter. There is intentionally **no `font-mono`** in the app — use
  `tabular-nums` (Inter has tabular figures) for aligned numbers, not a monospace
  class.

## Linting

ESLint uses a **flat config** (`eslint.config.mjs`) that spreads
`eslint-config-next/core-web-vitals` **directly** — `eslint-config-next@16`
ships native flat-config arrays, so wrapping them in `FlatCompat` double-wraps
the plugins and throws a "Converting circular structure to JSON" error. `eslint`
and `eslint-config-next` are declared devDependencies (keep `pnpm-lock.yaml` in
sync; Vercel uses frozen-lockfile). `pnpm lint` should stay **green (0 errors)**.

## The advisory react-hooks v6 warnings (33, intentionally `warn`)

Next 16 bundles **`eslint-plugin-react-hooks` v6**, which ships the **React
Compiler** rule suite (`set-state-in-effect`, `refs`, `immutability`, `purity`,
`static-components`, `incompatible-library`). This codebase predates the
compiler, so these fire on patterns that are **correct in standard React**. They
are downgraded to **warnings** in `eslint.config.mjs` on purpose — do **not**
re-promote them to errors or mass-refactor to silence them. The classic
load-bearing rules (`rules-of-hooks`, `exhaustive-deps`) keep their default
severities.

Why each is left (they are resolvable, but the fix is a real refactor with
regression risk, and several are false positives for our constraints):

- **`set-state-in-effect`** — flags SSR-hydration effects (read `localStorage`
  then `setState`, which *must* be post-mount, e.g. `use-sidebar-context`) and
  reset-on-prop-change effects. "Compliant" rewrites mean `useSyncExternalStore`
  / derived state per hook — easy to introduce hydration mismatches.
- **`refs`** — flags the deliberate `ref.current = latest` write during render
  (e.g. `use-page-actions`) used to avoid effect-dependency churn / button
  flicker. The "fix" reintroduces the flicker.
- **`incompatible-library`** — `@tanstack/react-virtual`; not fixable in our code.
- **`immutability` / `purity`** — conservative compiler analysis (e.g. the login
  TOTP auto-submit effect); not real mutations.
- **`static-components`** — a Recharts `content={<CustomTooltip/>}` defined in
  render (closes over theme); hoisting means threading every prop back through.
- **`@next/next/no-page-custom-font`** — no longer applies: Inter is the
  app's own `@font-face` (see Fonts), not a Google Fonts `<link>`.

When **genuinely** missing a stable dep (a `useCallback`/`useMemo`/router/setState
dispatcher), add it. When excluding a dep is intentional (the flight-form
re-init/auto-save effects keyed on `resolvedFlight?.id` — depending on the full
object clobbers in-progress edits on every reactive Dexie write), add an
`// eslint-disable-next-line react-hooks/exhaustive-deps` **with a rationale**.

Clearing the remaining warnings is a deliberate "adopt the React Compiler"
project, individually tested — not a piecemeal lint cleanup.

**New code, however, must not add new advisory warnings** — write it
compiler-clean and keep the baseline as a cap: `pnpm lint:ci` fails past 33, and a
change that clears some lowers the number in `package.json`.
In practice: put `setState` inside callbacks / event handlers / subscription or
timeout callbacks rather than synchronously in an effect body, derive state
instead of effect-then-setState, and avoid `useLiveQuery` in new components
(read counts via an async effect + the sync `onDataChanged` subscription, as
`components/first-sync-splash.tsx` does).

## Environment Variables

- `MONGODB_URI` — MongoDB connection string (required)

## Console Logging

Debug logs use prefixed format: `[App]`, `[Auth]`, `[SW]`, `[UserDB]`, `[Sync]`, etc.

## Things to avoid

- Do not load Inter from Google again, or through `next/font` (it renames the family that canvas measurement names) — it is `public/fonts/inter/` and `@font-face` in globals.css
- Do not introduce Turbopack — the project explicitly uses Webpack due to OCR/ONNX compatibility
- Do not add a second test framework — Vitest is the one in use, for the logic (`pnpm test`, next to its subject) and for the browser (`pnpm test:e2e`, `playwright` as a library, never its runner)
- Do not reintroduce a second typeface — Inter is the single app font (`--font-sans` and `--font-mono` both resolve to Inter); use `tabular-nums` for aligned numbers, never a `font-mono` class or a new Google-Fonts `<link>`
- Do not leave dead code to rot: a dead-code scan (`npx knip`) plus `tsc --noUnusedLocals` found ~2,150 lines nothing reached (Dec 2026). A store function, hook or barrel export nobody imports is deleted, not kept "in case"
- Do not ship an image at more pixels than the largest screen it fills — images are `unoptimized`, so the file served IS the file decoded; the login background was a 4600px JPEG (1.25MB, ~57MB decoded) and is a 3000px WebP (174KB)
- Do not let the wheel picker emit a value before its settle lands, and do not let a zero-length settle stop between rows — the library (`@ncdai/react-wheel-picker`, `patches/`) truncated the index on both paths, so releasing between 09 and 10 always took 09 and a controlled picker's own value change cancelled the settle on every release. A release held still (>100ms since the last move) has no fling and settles to the NEAREST row. And do not let it refuse a touch that is not `cancelable` — WebKit sends one where it has not routed the region's listeners synchronously, and the calendar's wheels then did not move at all on an iPhone; the patch drags regardless and the wheel is `touch-action: none`. The patch is part of webpack's cache key (`PATCHES_FINGERPRINT` in `next.config.mjs`): webpack re-reads `node_modules` only on a version change and a patch keeps the version, so a restored `.next/cache` shipped the unpatched module. A new patch goes through `pnpm patch`, with `patchedDependencies` in `package.json` (not `pnpm-workspace.yaml`) and only the patch lines changed in the lockfile
- Do not load a cross-origin resource without CORS (`crossOrigin="anonymous"`, or a CORP header from its server) — every response carries `Cross-Origin-Embedder-Policy: require-corp` so the OCR engine can run multi-threaded, and a no-cors cross-origin image, script or iframe is now BLOCKED, not merely opaque. Do not drop the COOP/COEP headers to get one working, and do not switch to `credentialless` (Safari lacks it, so the platforms would diverge)
- Do not lower `experimental.staleTimes` or let the client router refetch a page it already holds — the first tab switch after five minutes away waited on a server round trip
- Do not import `@/lib/db` or `@/hooks/data` from anything the root layout loads (the auth provider, the sign-in page, `/sign`) — `lib/db/init.ts` and the one store it needs
- Do not turn `ignoreBuildErrors` back on, write `latest` for a dependency's version, or leave work running after a route has answered but through `after()`
- Do not raise `--max-warnings`, skip a check, or merge over a red one
