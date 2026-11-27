import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["apps/api/test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["apps/api/src/commerce.ts", "apps/api/src/auth.ts"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "artifacts/coverage",
    },
  },
});
