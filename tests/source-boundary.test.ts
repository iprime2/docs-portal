import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// lib/source.ts is the one door to the documents store: pages and route handlers import it, never a provider, so a
// new provider touches no page or route; and no client module reaches it, so the store's code and settings stay on
// the server. The repository does not use the `server-only` package (next.config.ts imports lib/source.ts too).

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SEAM = "lib/source.ts";
const PROVIDERS = ["lib/github.ts"];
const rel = (file: string) => relative(ROOT, file).split(sep).join("/");

/** Every .ts and .tsx file of the app: app/, components/, lib/ and the root's proxy.ts and next.config.ts. */
const appFiles = [
  ...["app", "components", "lib"].flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
      .map((e) => join(e.parentPath, e.name)),
  ),
  join(ROOT, "proxy.ts"),
  join(ROOT, "next.config.ts"),
];

// `import … from "x"`, `import "x"`, `export … from "x"` and `import("x")`; `import type` and `export type` are
// erased from the build, so they are left out of what a module loads.
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gm;
// The same with `import type` and `export type`: a provider's type in a page ties that page to the store just as much.
const ANY_IMPORT = /^\s*(?:import|export)\s+(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gm;

/** The app's own files a file imports (packages left out); with ANY_IMPORT, type-only imports too. */
function imports(file: string, pattern = IMPORT): string[] {
  return [...readFileSync(file, "utf8").matchAll(pattern)].flatMap((m) => {
    const spec = m[1] ?? m[2];
    const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? join(dirname(file), spec) : null;
    const found = base && [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((f) => existsSync(f) && statSync(f).isFile());
    return found ? [found] : [];
  });
}

/** Every app file `entry` loads, itself included, following imports and dynamic imports. */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    imports(file).forEach(visit);
  };
  visit(entry);
  return new Set([...seen].map(rel));
}

const clientModules = appFiles.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));

describe("the documents store's boundary", () => {
  it("is crossed only through lib/source.ts: no page, route handler or other module imports a provider, not even a type", () => {
    const direct = appFiles.filter((f) => imports(f, ANY_IMPORT).some((target) => PROVIDERS.includes(rel(target))));
    expect(direct.map(rel)).toEqual([SEAM]);
  });

  it("keeps lib/source.ts and its providers out of every client module, also through other modules", () => {
    expect(clientModules.length).toBeGreaterThan(10);
    for (const file of clientModules) {
      const server = [...reachable(file)].filter((f) => f === SEAM || PROVIDERS.includes(f));
      expect(server, rel(file)).toEqual([]);
    }
  });

  it("follows imports, so the two checks above can fail", () => {
    expect(reachable(join(ROOT, "app/browse/page.tsx"))).toContain(SEAM); // a server page reads through the seam
    expect(reachable(join(ROOT, "app/preview/preview.tsx"))).toContain("app/preview/office.ts"); // a dynamic import
    expect(reachable(join(ROOT, "app/preview/preview-bar.tsx"))).toContain("lib/save.ts"); // through another module
    // lib/library-health.ts, safe for client code, takes only a type from the seam: the first check sees it, and the
    // second rightly does not, as the type is erased from the build
    expect(imports(join(ROOT, "lib/library-health.ts"), ANY_IMPORT).map(rel)).toContain(SEAM);
    expect(reachable(join(ROOT, "lib/library-health.ts"))).not.toContain(SEAM);
  });
});
