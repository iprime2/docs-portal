import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

// Runs against a production build (`npm run build` first) with made-up settings: no real GitHub access.
export default defineConfig({
  testDir: "e2e",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/auth/providers`,
    reuseExistingServer: false,
    env: {
      NEXTAUTH_URL: `http://localhost:${PORT}`,
      NEXTAUTH_SECRET: "e2e-only-secret",
      ALLOWED_GITHUB_ID: "1001",
      GITHUB_ID: "e2e-client-id",
      GITHUB_SECRET: "e2e-client-secret",
      // GITHUB_TOKEN and DOCS_REPO are left unset on purpose: the app must fail closed.
    },
  },
});
