import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Runs against a REAL backend (started by scripts/run-integration.sh). Not part of `npm test`.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/integration/**/*.test.{ts,tsx}"],
    testTimeout: 30000,
    hookTimeout: 60000,
    css: false,
    environmentOptions: { jsdom: { url: "http://localhost:5173" } }, // matches the backend CORS allow-list
    fileParallelism: false,
  },
});
