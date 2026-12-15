import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/permissions/**/*.test.ts", "tests/model/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
