import { spawn } from "node:child_process"
import { existsSync } from "node:fs"

export const PORT = 3211

/** The built app on a port of its own, for as long as the tests run. */
export default async function serve() {
  if (!existsSync(".next/BUILD_ID")) throw new Error("No build to test: run `pnpm build` first.")
  const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { stdio: "ignore" })
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://localhost:${PORT}/login`).then((r) => r.ok, () => false)) return () => void app.kill()
    await new Promise((r) => setTimeout(r, 200))
  }
  app.kill()
  throw new Error("The app did not start.")
}
