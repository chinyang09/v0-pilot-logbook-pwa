import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The guide is read by what loads it: a rule file by its `paths:`, and it is cut
 * short past a size. A glob that matches nothing is a rule nobody will see.
 */
const ROOT = path.resolve(__dirname, "../..");
const DIR = path.join(ROOT, ".claude/rules");
const rules = readdirSync(DIR).filter((f) => f.endsWith(".md"));
const guide = readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8");
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 }).split("\n");

function matcher(glob: string): RegExp {
  const body = glob.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (m) =>
    m === "**/" ? "(?:.*/)?" : m === "**" ? ".*" : m === "*" ? "[^/]*" : m === "?" ? "[^/]" : `\\${m}`,
  );
  return new RegExp(`^${body}$`);
}

const pathsOf = (text: string) => [...(/^---\npaths:\n([\s\S]*?)---\n/.exec(text)?.[1] ?? "").matchAll(/- "(.+)"/g)].map((m) => m[1]);

describe("the guide", () => {
  it("is short enough to be read", () => {
    expect(guide.split("\n").length).toBeLessThan(200);
  });

  it.each(rules)("%s is in the table, loads, and is not cut short", (name) => {
    const text = readFileSync(path.join(DIR, name), "utf8");
    expect(guide).toContain(`\`${name}\``);
    expect(text.length).toBeLessThan(40_000);
    const globs = pathsOf(text);
    expect(globs.length).toBeGreaterThan(0);
    const stale = globs.filter((g) => !files.some((f) => matcher(g).test(f)));
    expect(stale).toEqual([]);
  });

  it("names no rule file that is not there", () => {
    const named = [...guide.matchAll(/^\|[^|]*\| `([\w-]+\.md)` \|/gm)].map((m) => m[1]);
    expect(named.sort()).toEqual([...rules].sort());
  });
});
