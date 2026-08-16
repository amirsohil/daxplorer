import { defineConfig } from "vite";

// Relative base so the built site works when served from a GitHub Pages
// project path (username.github.io/repo-name/) as well as locally.
export default defineConfig({
  base: "./",
});
