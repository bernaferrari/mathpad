import { defineConfig } from "vitest/config"
import { fileURLToPath } from "node:url"

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "node",
    // Numerical tests run with the worker's real deadlines. Leave CPU time for each evaluator.
    maxWorkers: 1,
    include: ["test/**/*.test.ts"],
    testTimeout: 20000,
  },
})
