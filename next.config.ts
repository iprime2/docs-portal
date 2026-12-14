import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy() },
];

/**
 * Scripts, requests, frames and workers only from this site, GitHub's download host (previews, zips and
 * tools fetch through the download route's redirect) and local blob: URLs. Next.js needs inline scripts
 * without per-request nonces; `next dev` also needs eval and its reload socket.
 */
function contentSecurityPolicy() {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    `connect-src 'self' https://raw.githubusercontent.com${dev ? " ws:" : ""}`,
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
 * the link, which answers with a redirect to GitHub's download host; browsers check that redirect against
 * form-action too, so this page alone allows that host there.
 */
const sharePagePolicy = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "form-action 'self' https://raw.githubusercontent.com",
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
    // a later entry replaces the same header: the share link's page gets its own policy, every other page keeps the one above
    { source: "/api/share/:token", headers: [{ key: "Content-Security-Policy", value: sharePagePolicy }] },
  ],
  redirects: async () => [{ source: "/", destination: "/browse", permanent: false }],
};

export default nextConfig;
