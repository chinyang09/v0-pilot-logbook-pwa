import { createRequire } from "node:module";
import path from "node:path";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The in-browser OCR engine imports bare `onnxruntime-web`, whose default
 * entry is the JSEP build: WebGPU + WebNN on top of WebAssembly, with a 24MB
 * binary. The engine only ever creates plain WASM sessions, so the extra 12MB
 * was downloaded and compiled for nothing. `./wasm` is the same runtime
 * without them (11.9MB).
 *
 * And the NON-bundled build of it: the bundle inlines the Emscripten glue and
 * starts each engine thread from its own URL, which webpack emits under a
 * content hash nothing can precache — so a threaded engine could not start
 * offline. The plain build imports the glue from `env.wasm.wasmPaths.mjs`, a
 * stable `/models/` URL the service worker holds (scripts/copy-ort-wasm.mjs),
 * and the threads start from there. If the layout ever changes the build
 * simply keeps the default entry.
 */
function ortWasmOnlyEntry() {
  try {
    const fromApp = createRequire(import.meta.url);
    return path.join(path.dirname(fromApp.resolve("onnxruntime-web/wasm")), "ort.wasm.min.mjs");
  } catch {
    return null;
  }
}
const ORT_WASM_ONLY = ortWasmOnlyEntry();

/**
 * A fingerprint of `patches/` (pnpm's patched dependencies), folded into
 * webpack's persistent cache version below.
 *
 * Webpack treats `node_modules` as immutable and re-reads a package only when
 * its `package.json` VERSION changes — and a pnpm patch keeps the version. A
 * build restoring the previous `.next/cache`, which Vercel does, therefore
 * shipped the UNPATCHED module: measured locally, the wheel picker's second
 * patch never reached the bundle until the cache was deleted.
 */
function patchesFingerprint() {
  try {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "patches");
    const hash = createHash("sha256");
    for (const name of readdirSync(dir).sort()) hash.update(name).update(readFileSync(path.join(dir, name)));
    return hash.digest("hex").slice(0, 16);
  } catch {
    return null;
  }
}
const PATCHES_FINGERPRINT = patchesFingerprint();

/**
 * The Content Security Policy the app should run under — sent REPORT-ONLY
 * for now (see `headers()`). Everything is same-origin: the lookups go
 * through the app's own /api, the fonts and OCR files are served from
 * public/. `'unsafe-inline'` scripts for the palette boot script and Next's
 * inline payloads (a nonce would make every page dynamic); `'wasm-unsafe-eval'`
 * for the OCR engine; `blob:` for its worker and the photo previews.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  agentRules: false,
  images: {
    unoptimized: true,
  },
  // The client router keeps each page's server payload this long. Every page
  // is a client-rendered shell whose payload never changes within a build,
  // so there is nothing to refetch — but at the defaults (5 min static, 0
  // dynamic) a tab switch after a few minutes away waited on a round trip to
  // the server first: ~350ms on a 300ms link, seconds on a phone whose radio
  // had gone to sleep in the background. Kept for the life of the page; a new
  // build arrives with the reload the update banner asks for.
  experimental: {
    // `next dev` writes an AGENTS.md of its own into the project; CLAUDE.md is
    // the one guide here. (With `agentRules` below.)
    agentUpgrade: false,
    staleTimes: { dynamic: 60 * 60 * 24, static: 60 * 60 * 24 * 30 },
  },
  // PROFILE_BUILD=1 only: ship source maps so a CPU profile names functions.
  productionBrowserSourceMaps: process.env.PROFILE_BUILD === "1",
  compiler: {
    // Strip console.* from production client bundles (SWC transform — applies
    // even with the webpack bundler). The app logs verbosely ([Sync], [Auth],
    // [FDP-chart] per-render diagnostics…), which costs real time on iOS.
    // error/warn are kept so production issues still surface.
    removeConsole: { exclude: ["error", "warn"] },
  },
  // Empty turbopack config to allow webpack config for builds
  turbopack: {},
  // Cross-origin ISOLATION, which is what hands the page SharedArrayBuffer
  // and so lets the in-browser OCR engine run on several threads
  // (lib/ocr/engine/browser.ts). Everything the app loads is same-origin
  // except Google Fonts, which is fetched in CORS mode (crossOrigin=
  // "anonymous") and so satisfies `require-corp`. `credentialless` would be
  // laxer but Safari does not support it, and both platforms must behave the
  // same. A page served from an older cache without these headers simply
  // runs the engine single-threaded.
  // The manifest is answered per device — its colours are what Android paints
  // an installed app's navigation bar with (lib/pwa/manifest.ts). Its URL is
  // the one every installed app was made from, so it stays /manifest.json.
  async rewrites() {
    return [
      { source: "/manifest.json", destination: "/api/manifest" },
      // A signing link carries its secret in the path (lib/signing/public-path.ts); it is one page.
      { source: "/sign/:token", destination: "/sign" },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          // Defence in depth for a passkey and authenticator-code sign-in
          // (Muse audit, Dec 2026): the site only had HSTS and the two above.
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Never framed, anywhere (clickjacking). Both spellings: the CSP
          // directive is the standard, X-Frame-Options the older browsers'.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Off what the app never uses. Not the camera: the photo import is a
          // file input, which the policy does not govern, and a future
          // in-app camera should not have to find this line first.
          { key: "Permissions-Policy", value: "microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
          // The full policy, REPORTED only, so a missed source shows in the
          // console instead of breaking the app. Promote it to
          // Content-Security-Policy once a release runs clean. It allows the
          // two inline start-up scripts (the palette, Next's own) and
          // WebAssembly for the OCR engine.
          { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
        ],
      },
      {
        // The signer's page (lib/signing/): nothing it links to learns where from.
        source: "/sign/:token*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        // Versioned names (`inter-v21-…`): a new version is a new URL.
        source: "/fonts/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // The two PP-OCRv4 models and their keys are fixed files of the
        // @gutenye package; a new model comes with a new name. Cached for a
        // year, so a check costs nothing. NOT the runtime beside them
        // (`ort-wasm-simd-threaded.*`): it follows onnxruntime-web at the same
        // URL and must match the code loading it, so it is still revalidated.
        source: "/models/:file(ch_PP-OCRv4_det_infer\\.onnx|ch_PP-OCRv4_rec_infer\\.onnx|ppocr_keys_v1\\.txt)",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // The app icons and launch screens: a day, then revalidated.
        source: "/:file(icon-[a-z0-9-]+\\.png|apple-icon\\.png|favicon\\.ico|icon\\.svg)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        source: "/splash/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
  webpack: (config, { isServer }) => {
    if (PATCHES_FINGERPRINT && config.cache && typeof config.cache === "object") {
      config.cache.version = `${config.cache.version ?? ""}|patches:${PATCHES_FINGERPRINT}`;
    }
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push({ sharp: "commonjs sharp" });
    } else {
      // Client-side: provide fallbacks for Node.js modules
      config.resolve = config.resolve || {};
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
      if (ORT_WASM_ONLY) {
        config.resolve.alias = { ...config.resolve.alias, "onnxruntime-web$": ORT_WASM_ONLY };
      }
    }

    // Ignore ONNX and large binary files from webpack processing
    config.module = config.module || {};
    config.module.noParse = config.module.noParse || [];
    if (!Array.isArray(config.module.noParse)) {
      config.module.noParse = [config.module.noParse];
    }
    config.module.noParse.push(/\.onnx$/);
    config.module.noParse.push(/\.wasm$/);

    return config;
  },
  // File tracing decides what ships inside each serverless function.
  //
  // Server OCR (`/api/ocr`) needs onnxruntime-node, sharp and the two models
  // in @gutenye/ocr-models. Those used to be excluded wholesale (a
  // `.pnpm/**/*@gutenye*` pattern), so the deployed route could not load its
  // engine and EVERY photo was uploaded, refused, and then read by the slow
  // in-browser engine from cold. The weight that exclusion was avoiding is
  // onnxruntime-node's binaries for six platforms (~247MB); a function only
  // ever runs linux-x64 (32MB), so only the other five are dropped.
  outputFileTracingExcludes: {
    "*": [
      "node_modules/kerberos/**/*",
      // Browser model files (served via public/)
      "public/models/**/*",
      // onnxruntime-node ships every platform's binary; Vercel runs linux-x64.
      "node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/darwin/**/*",
      "node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/win32/**/*",
      "node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/linux/arm64/**/*",
    ],
  },
  // What the tracer cannot see: the models are opened by a path computed at
  // runtime (`@gutenye/ocr-models/node`), the native library is loaded by the
  // binding rather than imported, and geo-tz opens its zone data the same way.
  outputFileTracingIncludes: {
    "/api/ocr": [
      "node_modules/.pnpm/@gutenye+ocr-models@*/node_modules/@gutenye/ocr-models/assets/ch_PP-OCRv4_det_infer.onnx",
      "node_modules/.pnpm/@gutenye+ocr-models@*/node_modules/@gutenye/ocr-models/assets/ch_PP-OCRv4_rec_infer.onnx",
      "node_modules/.pnpm/@gutenye+ocr-models@*/node_modules/@gutenye/ocr-models/assets/ppocr_keys_v1.txt",
      "node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/**/*",
    ],
    ...Object.fromEntries(
      ["/api/timezone", "/api/submissions/airport", "/api/enrichment/batch"].map((route) => [
        route,
        ["node_modules/.pnpm/geo-tz@*/node_modules/geo-tz/data/timezones.geojson.geo.dat"],
      ]),
    ),
  },
  // Native modules and runtime-resolved model paths: loaded by Node, not bundled.
  // geo-tz opens its zone data beside its own file: bundled, it looked for it
  // in the build's folder and answered "" for every zone with a border in it.
  serverExternalPackages: ["@gutenye/ocr-models", "geo-tz", "onnxruntime-node", "sharp"],
};

export default nextConfig;
