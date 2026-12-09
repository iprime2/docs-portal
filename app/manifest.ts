import type { MetadataRoute } from "next";

/** "Add to Home Screen": opens full-screen at /browse. Public (browsers fetch it without cookies), so it names nothing private. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Docs",
    short_name: "Docs",
    start_url: "/browse",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
