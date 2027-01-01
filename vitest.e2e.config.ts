import { defineConfig } from "vitest/config"
import path from "node:path"

/** The app itself, in a browser (`e2e/app.ts`). Needs a build: `pnpm build && pnpm test:e2e`. */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
  test: {
    include: ["e2e/**/*.e2e.ts"],
    globalSetup: "./e2e/serve.ts",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    maxWorkers: 3,
    // A browser on a busy machine, once more before it is called broken.
    retry: process.env.CI ? 1 : 0,
  },
})
