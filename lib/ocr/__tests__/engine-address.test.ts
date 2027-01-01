import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

/**
 * The photo reader's engine is served at an address with no version in it and
 * held by the service worker for good, so an upgrade would start new code on
 * the old engine until the worker had looked again. It is pinned, and has not
 * moved: renaming it now would only make every device fetch 12MB again.
 *
 * Upgrading onnxruntime-web? Give the two files the new version in their names
 * (`ort-wasm-<version>.wasm` / `.mjs`) in scripts/copy-ort-wasm.mjs,
 * lib/ocr/engine/browser.ts, public/sw.js and .gitignore, then this line.
 */
it("onnxruntime-web is the version its unversioned address was given for", () => {
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"))
  expect(dependencies["onnxruntime-web"]).toBe("1.23.2")
  const held = [...readFileSync("public/sw.js", "utf8").matchAll(/"\/models\/(ort-wasm[^"]+)"/g)].map((m) => m[1])
  const loaded = readFileSync("lib/ocr/engine/browser.ts", "utf8")
  expect(held).toHaveLength(2)
  for (const name of held) expect(loaded).toContain(`/models/${name}`)
})
