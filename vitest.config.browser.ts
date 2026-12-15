import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { railwayServer } from "./jazz.server.js";
import { defineConfig } from "vitest/config";
import topLevelAwait from "vite-plugin-top-level-await";
import wasm from "vite-plugin-wasm";

export default defineConfig({
  plugins: [wasm(), topLevelAwait(), react(), railwayServer()],
  optimizeDeps: { exclude: ["jazz-wasm"] },
  worker: {
    plugins: () => [wasm(), topLevelAwait()],
  },
  test: {
    browser: {
      enabled: true,
      provider: playwright({
        launchOptions: {
          args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        },
      }),
      instances: [{ browser: "chromium", headless: true }],
    },
    include: ["tests/browser/**/*.test.tsx"],
    setupFiles: ["tests/browser/setup-react.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    sequence: { concurrent: false },
  },
});
