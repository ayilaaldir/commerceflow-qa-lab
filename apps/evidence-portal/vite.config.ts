import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "./",
  publicDir: ".local/public",
  plugins: [react()],
  build: { sourcemap: false },
});
