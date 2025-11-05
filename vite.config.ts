import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const target = process.env.VITE_BACKEND_URL || "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": {
        target,
        changeOrigin: true,
        secure: false,   // 
        ws: true,        // websocket for Conductor events
      },
    },
  },
});
