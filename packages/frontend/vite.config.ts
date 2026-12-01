import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4317",
        changeOrigin: true,
        // Keep the event stream unbuffered: forward chunks as they arrive.
        configure: (proxy) => {
          proxy.on("proxyRes", (proxyRes) => {
            if (String(proxyRes.headers["content-type"] ?? "").includes("text/event-stream")) {
              proxyRes.headers["cache-control"] = "no-cache, no-transform";
              proxyRes.headers["x-accel-buffering"] = "no";
            }
          });
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    // Ship runs the suite while other cards' sessions and tests share the Mac. At rest main.test.tsx's beforeAll takes
    // up to 3 s to import the whole app and the slowest test 2 s, close enough to Vitest's 10 s and 5 s defaults that a
    // busy machine failed a landing. A hung test still fails, just later.
    hookTimeout: 60_000,
    testTimeout: 20_000,
    // Stylesheets stay empty in tests, except `?raw` reads, which src/styles/rules.test.ts checks as text.
    css: { include: /[?&]raw\b/ },
  },
});
