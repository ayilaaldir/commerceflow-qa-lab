import { defineConfig } from "@playwright/test";
import { join } from "node:path";
import { advancedProjects } from "./tests/metadata/projects.ts";
const run = (process.env.CF_RUN_ID ??=
  new Date().toISOString().replace(/[:.]/g, "-") + "-direct");
if (!/^[a-zA-Z0-9-]+$/.test(run)) throw Error("Invalid run identifier.");
const advanced = process.env.CF_PHASE === "3";
const dir = join("artifacts", advanced ? "phase-3" : "phase-2", run);
process.env.PLAYWRIGHT_BROWSERS_PATH = join(
  process.cwd(),
  ".local",
  "pw-browsers",
);
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 2,
  retries: 0,
  forbidOnly: true,
  timeout: 30000,
  expect: { timeout: 6000 },
  outputDir: join(dir, "diagnostics"),
  reporter: [
    ["line"],
    ["html", { outputFolder: join(dir, "html"), open: "never" }],
    ["json", { outputFile: join(dir, "results.json") }],
    ["junit", { outputFile: join(dir, "junit.xml") }],
    ["./tests/metadata/reporter.ts", { dir }],
  ],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 8000,
    navigationTimeout: 10000,
  },
  projects: advanced
    ? advancedProjects
    : process.env.CF_SUITE === "diagnostic"
      ? [
          {
            name: "diagnostic",
            testMatch: "**/diagnostics/*.probe.ts",
            use: { browserName: "chromium" },
          },
        ]
      : [
          { name: "api", testMatch: "**/api/**/*.spec.ts" },
          {
            name: "chromium",
            testMatch: "**/e2e/**/*.spec.ts",
            use: {
              browserName: "chromium",
              viewport: { width: 1280, height: 900 },
            },
          },
        ],
});
