import { defineConfig } from "vitest/config";
import { reactWithCompiler } from "./vite.config";

export default defineConfig({
  plugins: [reactWithCompiler()],
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    // Longer than a query waits (tests/setup.ts).
    testTimeout: 20_000,
    clearMocks: true,
    restoreMocks: true
  }
});
