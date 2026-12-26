import type { MetadataRoute } from "next";

/*
 * Colours follow the app's default (dark) theme so the launch splash hands over to the first
 * paint without a flash: background = dark canvas token, theme = the same so the status bar blends.
 * Shortcuts pass through the login gate so the requested action survives an expired session.
 */
const shortcut = (path: string) => `/login?next=${encodeURIComponent(path)}`;
const ICON = { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" } as const;

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Khata: money and splits",
    short_name: "Khata",
    description: "Track spending, review your budget, split bills and settle up.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    // No window-controls-overlay: the layout does not reserve the titlebar area on desktop installs.
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#000000",
    theme_color: "#000000",
    lang: "en",
    dir: "ltr",
    categories: ["finance", "productivity", "utilities"],
    prefer_related_applications: false,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-monochrome-512.png", sizes: "512x512", type: "image/png", purpose: "monochrome" },
    ],
    shortcuts: [
      { name: "Add entry", short_name: "Add", description: "Add a bank or cash entry", url: shortcut("/?action=add&source=shortcut"), icons: [ICON] },
      { name: "Split expense", short_name: "Split", description: "Split a bill with friends or a group", url: shortcut("/?action=split&source=shortcut"), icons: [ICON] },
      { name: "Balances", short_name: "Balances", description: "Who owes whom, and settle up", url: shortcut("/balances?source=shortcut"), icons: [ICON] },
      { name: "Scan receipt", short_name: "Scan", description: "Add an entry from a receipt", url: shortcut("/?action=receipt&source=shortcut"), icons: [ICON] },
    ],
  };
}
