import { resolve } from "node:path";
import { defineConfig } from "vite";

// Three entry points rather than one. The legal pages are plain documents, so they are
// separate HTML files instead of client-side routes: that way they work on any static
// host without rewrite rules, and a direct link to /privacy.html never 404s.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        privacy: resolve(import.meta.dirname, "privacy.html"),
        terms: resolve(import.meta.dirname, "terms.html"),
      },
    },
  },
});
