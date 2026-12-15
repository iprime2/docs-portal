import type { NextConfig } from "next";
import { getSource } from "./lib/source";

/** Where the documents' download links point (GitHub's download host): previews, zips, tools and share links go there. */
const downloads = getSource().downloadOrigin;

const securityHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy({ avatars: true }) },
];

/**
 * Scripts, requests, frames and workers only from this site, the source's download host (previews, zips and
 * tools fetch through the download route's redirect) and local blob: URLs. Next.js needs inline scripts
 * without per-request nonces; `next dev` also needs eval and its reload socket. `avatars`: images from GitHub's
 * avatar host too, for the account menu (lib/account.ts); never on the public sign-in page.
 */
function contentSecurityPolicy({ avatars }: { avatars: boolean }) {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${avatars ? " https://avatars.githubusercontent.com" : ""}`,
    "font-src 'self' data:",
    `connect-src 'self' ${downloads}${dev ? " ws:" : ""}`,
    "frame-src blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self' https://github.com",
  ].join("; ");
}

/**
 * A share link's page (app/api/share/[token]/route.ts) loads nothing and runs no script. Its one form posts back to
 * the link, which answers with a redirect to the source's download host; browsers check that redirect against
 * form-action too, so this page alone allows that host there.
 */
const sharePagePolicy = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  `form-action 'self' ${downloads}`,
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  headers: async () => [
    { source: "/:path*", headers: securityHeaders },
    // a later entry replaces the same header: the share link's page gets its own policy, and the public sign-in page
    // the same one as above without the avatar host, so it loads nothing from other sites; every other page keeps it
    { source: "/api/share/:token", headers: [{ key: "Content-Security-Policy", value: sharePagePolicy }] },
    { source: "/signin", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy({ avatars: false }) }] },
  ],
  redirects: async () => [{ source: "/", destination: "/browse", permanent: false }],
};

export default nextConfig;
