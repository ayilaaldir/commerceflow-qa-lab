import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const start = new Date();
if (process.env.CF_GATE_RUN && !/^[a-zA-Z0-9-]+$/.test(process.env.CF_GATE_RUN))
  throw Error("Invalid gate identifier.");
const dir = join(
  "artifacts",
  "phase-2",
  process.env.CF_GATE_RUN
    ? process.env.CF_GATE_RUN + "-vitest"
    : start.toISOString().replace(/[:.]/g, "-") +
        "-vitest-" +
        randomUUID().slice(0, 8),
);
mkdirSync(dir, { recursive: true });
const r = spawnSync(
  process.execPath,
  [
    "node_modules/vitest/vitest.mjs",
    "run",
    "--coverage",
    "--coverage.reportsDirectory=" + join(dir, "coverage"),
    "--reporter=default",
    "--reporter=json",
    "--reporter=junit",
    "--outputFile.json=" + join(dir, "results.json"),
    "--outputFile.junit=" + join(dir, "junit.xml"),
    ...process.argv.slice(2),
  ],
  { stdio: "inherit" },
);
if (r.error) throw r.error;
writeFileSync(
  join(dir, "run.json"),
  JSON.stringify(
    {
      startedAt: start,
      durationMs: Date.now() - start.valueOf(),
      exitCode: r.status,
      node: process.version,
      platform: process.platform,
    },
    null,
    2,
  ) + "\n",
);
console.log("Vitest reports in " + dir);
process.exitCode = r.status ?? 1;
