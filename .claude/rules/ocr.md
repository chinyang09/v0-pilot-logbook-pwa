---
paths:
  - "lib/ocr/**"
  - "app/api/ocr/**"
  - "components/photo-*.tsx"
  - "components/image-import-button.tsx"
  - "lib/utils/photo-flight.ts"
  - "lib/utils/flight-to-complete.ts"
  - "components/flight-form/use-form-photo.ts"
  - "app/share-photo/**"
  - "scripts/copy-ort-wasm.mjs"
  - "components/ocr-models-preloader.tsx"
  - "lib/utils/image-compress.ts"
---

# Times read from a photo: the engine, the two layouts, the check

## Camera OCR (`lib/ocr/oooi-extractor.ts`)

Two screenshot layouts are understood, plus a plain-text fallback. All three
run and the **best-scoring read wins** — a crop can look like either layout, and
`validateTimes` (OUT < OFF < ON < IN, plausible taxi/flight durations, computed
vs reported block) scores a nonsense parse near zero.

| Source | Shape | Extractor |
|---|---|---|
| Airbus MCDU AOC VOYAGE RPT | two columns, each alternating label / value | `extractFromColumns`, `extractFromLayout` |
| EFB flight-record **Time Summary** | one labelled row per event, PLANNED and ACTUAL columns | `extractFromTimeSummary` |

Time Summary maps Off Block / Takeoff / Landing / On Block → OUT / OFF / ON /
IN from the ACTUAL column, plus the planned times and the `3h50m` durations.
Two traps it handles explicitly: the yellow **delta** (`+00:05`) sits right
next to each value and parses as a perfectly good time (tokens starting `+`/`-`
are excluded), and the actual cell carries a **date** (`27 Jul 01:25`) that may
arrive as one OCR box or three.

**A read is never silent** (Muse audit, Dec 2026). A photo with no OUT / OFF /
ON / IN in it keeps the dialog open on "Couldn't read times from this photo"
and the two layouts it knows (`NO_TIMES_READ` in `image-import-button.tsx`) —
it used to close with nothing filled. A read that found times fills the form
and says so: a toast "4 times read from the photo" with Undo (the fields put
back as they were), and the times the read was UNSURE of (`unsureTimes`: in a
check `validateTimes` failed) say "From photo · check" under their label until
the pilot changes them.

**The photo is the front door** (the re-audit, 22 Dec 2026: "one photo at
the end of the flight, no keying" was a camera icon in the form's header).
ONE reader per form (`usePhotoReader`, `components/photo-reader.tsx`: the
progress dialog, the messages, a `tap` haptic when the times land) and every
way in calls its `read(file)`:

| Way in | Where | What it does |
|---|---|---|
| Read Times from Photo | `PhotoTimesRow`, right above Out | one tap to the camera, the library beside it, and **Confirm** at its end while tracked times wait (`tracked-times.ts`). Shown on a flight (not a simulator) that has begun, or is within the hour, within `PHOTO_ROW_DAYS` (14) of it and not signed or locked — a rule of the clock and the record, NEVER of the times on it: it came and went with them, so clearing Out slid it into Out's place and the lift of that swipe could land on the library (the owner, 22 Dec 2026). Always 64px, Confirm or not. A positioning sector gets it, Confirm alone, only while tracked times wait |
| the header's camera | `ImageImportButton` | Take Photo / Choose Photo, as before |
| Log, on the Flight Deck's flight card | `widgetContent` "flight", `PhotoAction` in `widget.tsx` | the capsule IS the camera (a label for a capture input); the photo goes with the flight as it opens |
| Capture Times (Android shortcut) | `/logbook?capture=1` | opens the sector just flown with its photo row lit (a new flight when none) |
| a photo SHARED into the app (Android) | manifest `share_target` → `POST /share-photo` → `receiveSharedPhoto` in sw.js → `/logbook?capture=shared` | the worker keeps the photo (`oooi-share`, one entry), the logbook opens the sector just flown and reads it |

- **Nothing is written before the pilot checks it** (the owner, 22 Dec 2026:
  "the photo will be shown along with where and what was OCRed … a clean
  structure of the out, off, on, in as a feedback for confirmation"): a read
  opens `PhotoReviewDialog` (`components/photo-review.tsx`) — the photo, each
  time OUTLINED where it was read (`locateReadTimes`: the token that holds
  it, below its own label on the MCDU, the ACTUAL column on the time summary;
  pinned on the seven real MCDU photos), and Out / Off / On / In editable
  beside it, a time the read was unsure of, or an hour from the tracked one,
  said on its row. Only **Use Times** writes them (and stamps the tracking
  confirmed); a time changed there drops the screen's own block and flight
  time so the form works them out. Inputs are 17px — under 16 an iPhone zooms.
- **The schedule is the company's** (`photoSchedule`, 26 Dec 2026): a photo's
  PLANNED column fills a blank and nothing else. Its planned on-block is worked
  out from the plan's trip time, no published arrival, and it had replaced four
  of them unsaid (TR124's 1505 became 1446). The extractors read times alone.
- **Which flight** a photo from outside is for: `flightToComplete`
  (`lib/utils/flight-to-complete.ts`) — the latest sector that has LANDED
  (its IN logged or held from tracking, else due in by its schedule, and never
  before the sector ahead of it was on blocks) and still lacks a time the
  PILOT logged; none landed, the latest begun; within 36 hours; a flight only,
  not signed or locked. It took the latest BEGUN, off flights with the tracked
  times laid in (`provisional`), so on a late turnaround the outbound read as
  complete and its photo went onto the RETURN leg, which then moved to the
  next day (the owner, 22 and 23 Dec 2026: TR308's on TR309, TR124's on
  TR125).
- **Every photo is checked against the flight it is about to go into**
  (`photoFlight`, `lib/utils/photo-flight.ts`, tested on both days): the
  photo's own PLANNED times, else tracking's, else the schedule. The check
  names the flight and its day; a photo of ANOTHER flight says "These look
  like TR124's times, not TR125's" and leads with **Open TR124** (the read is
  handed over, `ReadPhoto`, and checked again there), **Use Here** writing the
  times but not that photo's schedule; an OUT that moves the flight's day says
  "Moves the flight to …". Undo puts the date back with the times.
- **The ask crosses a navigation** as module state (`lib/ocr/photo-intent.ts`,
  `askPhotoFor` / `takePhotoIntent`), dropped after two minutes untaken. The
  form takes it for the flight it shows: a file is read at once; none lights
  the photo row and brings it into view — the camera opens only inside a tap
  on iOS, so that tap stays the pilot's.
- `usePhotoInputs` (`components/photo-inputs.tsx`) is the two hidden inputs
  (camera with `capture`, library without) — light, so the deck imports it
  without the reader. Import `warmOCR` from `@/lib/ocr/ocr-service`, not the
  barrel, outside the form.
- `/share-photo` also exists as a route (`app/share-photo/route.ts`) for a
  share that reaches the server before a worker controls the app: it opens
  the logbook. A changed manifest reaches an installed app when Chrome next
  checks it (about daily).

The flight number is deliberately NOT read from the Time Summary header — it is
the ICAO callsign (`TGW216`) where the logbook uses IATA (`TR216`).

**The MCDU report is read PER COLUMN** (`extractFromColumns`). Each label finds
its value on its OWN side of the screen, below it and above that side's next
label. Reading it as rows — a label row, then the row under it — only works
while every slot is filled, and a blank (`----`) is not read at all, so the two
columns drift out of step: on a real photo the left door time and the right
TAXI label came back as one line and IN was lost; with OUT and IN blank, a lone
FLIGHT value had no row partner. A box can hold more than one token
(`1232 0942` — the old library joined boxes, and detection can still merge
two close values), so a token's x is estimated from its character position
within the line's box. The row reader stays as a candidate; the best score still wins.

### The engine is OURS (`lib/ocr/engine/`)

The same two PP-OCRv4 models the `@gutenye` packages ship, with their numerics
(BGR, value/255, the 0.03 detection threshold, CTC greedy decode, reads below
0.5 mean confidence dropped) — but not their plumbing. `core.ts` is written
once for both runtimes; `node.ts` (onnxruntime-node + sharp) and `browser.ts`
(onnxruntime-web + the browser's own image decoder) only supply the sessions
and the pixels.

- **The keypad is DETECTED but never READ.** Recognition is the expensive half
  and scales with the number of boxes, and on an MCDU photo about half of them
  are keys. Boxes are recognised top to bottom and reading stops at the
  screen's last line (`MCDU_STOP`: `<AOC MENU` / `RETURN TO` / `SEND*` /
  `PRINT*`) — measured, 20–24 of 37–70 boxes. That is the "crop to the screen"
  without guessing where the screen is: a photo with no such line (a cropped
  shot, the EFB Time Summary) is simply read in full.
- **Detection runs at 800** (`DEFAULT_DET_SIDE`) while the boxes are cut from
  the full 1024 image, so recognition loses no detail. All seven photos read
  identically at 640, 800 and 1024.
- **Recognition is BATCHED** (`DEFAULT_BATCH` 4 — measured best; 8+ pads every
  line to the widest and gets slower). A batch may read past the stop line;
  those reads are dropped.
- **No OpenCV.** The library cut boxes out with opencv.js — 10MB the phone
  parsed before its first photo — for what, on level text, is a flood fill
  over a typed array (`boxesFromProbabilityMap`).
- **Lines come back one per box, in reading order, NOT joined into rows** —
  the extractors group rows themselves.
- **Both runtimes are PRIMED on warm-up** (`primeServerModels` /
  `primeBrowserModels`): a session's first run allocates its buffers and starts
  its threads, which was most of a second of the first photo's time. Priming at
  the real input shapes was measured and buys nothing over the small blanks.
- **Int8 models were tried and rejected.** Dynamic quantization (after folding
  the graph's `Constant` weights into initializers so the quantizer can see
  them) made recognition SLOWER in onnxruntime-web (734 vs 446ms) and read 0/7
  photos correctly; the int8 detector was slower too. The fp32 models stay.
- **A blank slot's dashes are dropped before the extractors see them**
  (`dropDashReads`). On the device engine, reading the ORIGINAL 12MP photo,
  photo 3's empty IN (`----`) came back as "1000" — at 0.64 confidence, in a
  box under half the median line height. Every real time across all seven
  photos and every engine reads at 0.88+ and ~0.6+ of the median height, so a
  digit-bearing read below 0.75 confidence or 0.55 of the median is a dash.

### The DEVICE reads first, the server is the backstop (`lib/ocr/ocr-service.ts`)

The server path was ~10s on a Pixel 10 in Singapore: resize and re-encode on
the phone, an upload, a function in US-East (`iad1`) that may be cold, a
MongoDB session lookup, the download. The device engine has none of that and
reads the same photo in ~1.5s once warm (4-core desktop Chromium; ~3.4s with
the CPU throttled 3×). So:

| | |
|---|---|
| camera button pressed | `warmOCR` loads and primes the DEVICE models (not the server) |
| photo arrives | `readOnDevice` |
| device not done after `HEDGE_MS` (4s) | the server is asked too; the first answer wins |
| device throws | the server is asked at once, and `deviceFailed` sends every later photo server-first (iOS before 16.4 has no WASM SIMD) |
| offline | the device's answer, or its error |

`ocr-routing.test.ts` pins that order.

- **The engine runs in a WORKER** (`engine/ocr.worker.ts`, driven by
  `engine/device.ts`), so the page's main thread is not one of ONNX Runtime's
  compute threads and stays free for the UI. A worker that will not start or
  dies falls back to the same engine on the page. `warmBrowserOCR` (idle, 3s
  after boot, online) starts the worker, which fetches its own chunk and ONNX
  Runtime's JavaScript so the service worker holds them for an offline photo.
- **Threads = min(4, cores − 1)**, leaving a core for the UI. On a 4-core host
  four engine threads against the page's rendering ran recognition ~3× slower
  than the idle benchmark.
- **Nothing on the page animates while a photo is read.** The glass's ambient
  drift used to be paused for it (`html[data-busy]`); the drift is now gone
  altogether (see "Smoothness" below), so there is nothing to hold. The import
  button's spinner went for the same reason: the processing dialog covers it.

### Speed — where the time went, and the rules that keep it fast

Measured on the seven real photos (`lib/ocr/__tests__/fixtures/mcdu/`):

| | Was | Is |
|---|---|---|
| Server OCR in production | **never ran**: file tracing dropped `@gutenye/ocr-node`, so every photo was uploaded, refused, then read in the browser from cold | runs |
| Server, 12MP photo | 19.4s (detection at 3072×4080) | ~0.43s (1024 image, detection at 800, keypad skipped; 4 cores) |
| Upload | the photo at 2048px, 0.5–2MB | 150–220KB |
| Browser engine runtime | 24MB JSEP build + 10MB opencv.js | 11.9MB WASM-only, no OpenCV |
| Browser threads | 1 | up to 4 (cross-origin isolated) |
| Browser, photo → form filled, cold / camera-menu warmed (4-core desktop Chromium) | 11.1s / 6.6s | 2.5–5.1s / ~1.5s (3× CPU throttle: ~3.4s warm) |
| Online on a phone | the server path, ~10s on a Pixel 10 | the device path, as above |
| After the read | a fixed 600ms pause | straight into the form |

- **Detection runs at whatever resolution it is handed.** `OCR_MAX_SIDE`
  (1024) caps it on the client AND again in the route (an old client still
  sends 2048).
- **Resize on PIXELS, not bytes.** `compressImage` skipped anything under 1MB,
  and a 12MP JPEG can be.
- **Only the UPLOAD is re-encoded.** The service compresses inside
  `processWithServerOCR`; the browser engine decodes the original straight to
  `OCR_MAX_SIDE` (`createImageBitmap` + one canvas draw), with no JPEG
  round trip in between.
- **The engine is woken when the camera button is PRESSED** (`warmOCR`, on pointerdown — the OS photo sheet follows): the device
  models load and run once while the pilot is still taking the photo. Only once
  the device has failed is the server's health check called instead, which
  boots the function and primes its models.
- **A failed server is skipped for five minutes** — each attempt costs an upload
  and a round trip before the fallback even starts. A 401 does not count. The
  server request carries a 20s timeout over the BODY as well.
- **The browser runtime is at STABLE URLs**, `/models/ort-wasm-simd-threaded.{wasm,mjs}`,
  copied from the installed `onnxruntime-web` by `scripts/copy-ort-wasm.mjs` on
  every `pnpm dev`/`pnpm build` (not committed — they must match the JS loading
  them) and cached by the service worker beside the models (fetched by the
  signed-in app, never by the worker's install — see PWA Details). The `.mjs` is
  the Emscripten glue AND the script every engine thread starts from, which is
  why the alias is the NON-bundled `ort.wasm.min.mjs`: the bundle inlines the
  glue and starts its threads from its own webpack-hashed URL, which nothing
  can precache, so a threaded engine could not have started offline.
- **Multi-threaded in the browser** (`ocrThreadCount`: up to 4, one core left for the UI). WASM threads
  need SharedArrayBuffer, which needs `crossOriginIsolated`, which needs
  `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy:
  require-corp` on every response (`next.config.mjs` `headers()`). Everything
  the app loads is same-origin — Inter included, since Dec 2026 (it was a
  Google Fonts stylesheet fetched in CORS mode). `credentialless`
  would be laxer but Safari lacks it. A page served from a cache predating the
  headers simply runs single-threaded.
- **The server uses every core** (`intraOpNumThreads: availableParallelism()`).

## Things to avoid

- Do not go back to ONE image input for the camera button — Android 14+ answers `accept="image/*"` with its Photo Picker, which has no camera. Two inputs (one `capture="environment"`), chosen from `PhotoSourceMenu`, whose rows are `<label>`s so the picker opens inside the tap (iOS refuses a file input opened outside the gesture)
- Do not choose the leg a photo is for by which has BEGUN, or from flights with the tracked times laid in without leaving those out (`provisional`) — the outbound's photo went onto the return leg; `flightToComplete` takes the latest LANDED. And do not write a photo's times without `photoFlight`'s check: a photo of another flight is said and that flight offered, never written silently, nor may a day move unsaid
- Do not exclude `.pnpm/**/*@gutenye*` (or any pattern that catches `@gutenye/ocr-models`, `onnxruntime-node` or `sharp`) from file tracing — that is what made the deployed `/api/ocr` fail with "Cannot find package '@gutenye/ocr-node'" for months, so every photo paid an upload and a refusal before being read slowly in the browser. Trim onnxruntime-node's OTHER platforms' binaries instead (`next.config.mjs`), and check `GET /api/ocr` reports `available: true` after a deploy
- Do not hand the OCR engine an image larger than `OCR_MAX_SIDE` — detection runs at whatever size it gets, and a 12MP photo took 19s where 1024px took 1s with identical results. Cap it on the client AND in the route, and decide on pixels, never file size
- Do not let the browser OCR engine load its runtime from webpack's hashed URL, or import bare `onnxruntime-web` without the WASM-only alias — the hashed copy cannot be precached (the first offline OCR failed) and the default entry is 24MB of WebGPU build the engine never uses. And keep the alias on the NON-bundled `ort.wasm.min.mjs`: the bundle starts its threads from its own hashed URL, so a threaded engine could not start offline; the plain build takes the glue (and the thread script) from `wasmPaths.mjs` at `/models/`
- Do not send a photo to the server first when the device can read it — the server path (re-encode, upload, a function in `iad1` that may be cold, a session lookup) was ~10s on a phone in Singapore, where the device engine reads it in ~1.5–3.5s. The device goes first, the server is the backstop (`HEDGE_MS`, or a device failure); `ocr-routing.test.ts` pins it
- Do not run the device OCR engine on the page's main thread — it runs in `engine/ocr.worker.ts`, so the UI is not one of its compute threads; and do not give it every core (`ocrThreadCount` leaves one for the UI)
- Do not let a digit read from a blank (`----`) slot reach the extractors — `dropDashReads` drops a digit-bearing read below 0.75 confidence or 0.55 of the median line height. On the device engine photo 3's empty IN read as "1000"; the `device` fixtures pin it
- Do not swap the OCR models for dynamically quantized int8 ones — measured in onnxruntime-web, recognition got slower and read none of the seven photos correctly
- Do not recognise every detected box — the OCR pipeline reads top to bottom and STOPS at the MCDU screen's last line (`MCDU_STOP`), so the keypad (half the boxes) never reaches the recognition model. A change that sorts, filters or batches the boxes must keep that order and the drop of anything read past the stop
- Do not go back to `@gutenye/ocr-node` / `ocr-browser` — their plumbing recognised the keypad, pulled in 10MB of opencv.js for the browser, and had no way to stop early. The models are the same; `lib/ocr/engine/core.ts` is the plumbing, once for both runtimes
- Do not write a photo's planned times over a flight's schedule, or anything of a photo's but its times — `photoSchedule`
- Do not upgrade onnxruntime-web without the version in its two files' names (`engine-address.test.ts` says where)
