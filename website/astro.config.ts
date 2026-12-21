import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://movo.bzielonka.pl",
  trailingSlash: "always",
  i18n: { locales: ["en", "pl"], defaultLocale: "en", routing: { prefixDefaultLocale: false } },
  integrations: [
    react(),
    sitemap({ i18n: { defaultLocale: "en", locales: { en: "en", pl: "pl" } } }),
  ],
  vite: {
    resolve: { alias: { "@": fileURLToPath(new URL("../src/web", import.meta.url)) } },
    plugins: [tailwindcss()],
  },
});
