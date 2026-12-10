import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // next-auth imports "next/server" without an extension, which only a bundler resolves: let Vite load it.
  test: { include: ["tests/**/*.test.ts"], environment: "node", server: { deps: { inline: ["next-auth"] } } },
});
