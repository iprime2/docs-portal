import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const FAKE_GITHUB = `http://127.0.0.1:${PORT + 10}`; // e2e/fake-github.mts

// Runs against a production build (`npm run build` first) with made-up settings: no real GitHub access.
// One app instance has no GitHub settings and must fail closed; the others read a fake GitHub on this machine.
const app = (port: number, github: Record<string, string>) => ({
  command: `npx next start -p ${port}`,
  url: `http://localhost:${port}/api/auth/providers`,
  reuseExistingServer: false,
  env: {
    AUTH_URL: `http://localhost:${port}`,
    AUTH_SECRET: "e2e-only-secret",
    ALLOWED_GITHUB_ID: "1001",
    GITHUB_ID: "e2e-client-id",
    GITHUB_SECRET: "e2e-client-secret",
    ...github,
  },
});
// Share links are on only against the fake (a made-up key); the app without GitHub settings has them off.
const fake = (repo: string) => ({ GITHUB_TOKEN: "fake-github-token", DOCS_REPO: repo, GITHUB_API_URL: FAKE_GITHUB, SHARE_SECRET: "e2e-only-share-secret-0123456789abcdef" });
const chrome = devices["Desktop Chrome"];

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "chromium", testIgnore: "fake/**", use: { ...chrome } },
    // The CSP allows file bytes from GitHub only; the fake serves them from loopback, so these tests bypass it.
    { name: "fake-github", testDir: "e2e/fake", testIgnore: "no-*.spec.ts", use: { ...chrome, bypassCSP: true, baseURL: `http://localhost:${PORT + 1}` } },
    { name: "fake-github-no-commits", testDir: "e2e/fake", testMatch: "no-commits.spec.ts", use: { ...chrome, baseURL: `http://localhost:${PORT + 2}` } },
    { name: "fake-github-no-tree", testDir: "e2e/fake", testMatch: "no-tree.spec.ts", use: { ...chrome, baseURL: `http://localhost:${PORT + 3}` } },
  ],
  webServer: [
    // GITHUB_TOKEN and DOCS_REPO are blank on purpose: the app must fail closed. No SHARE_SECRET: sharing is off.
    app(PORT, { GITHUB_TOKEN: "", DOCS_REPO: "", GITHUB_API_URL: "", SHARE_SECRET: "" }),
    { command: "node e2e/fake-github.mts", url: `${FAKE_GITHUB}/`, reuseExistingServer: false, env: { FAKE_GITHUB_PORT: String(PORT + 10) } },
    app(PORT + 1, fake("e2e/docs")),
    app(PORT + 2, fake("e2e/no-commits")),
    app(PORT + 3, fake("e2e/no-tree")),
  ],
});
