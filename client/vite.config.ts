import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { legalPages } from "./legal/plugin";

export default defineConfig({
  plugins: [react(), legalPages()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:4000",
    },
  },
});
