import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
const [mode = "all", ...extra] = process.argv.slice(2);
const root = process.cwd(),
  output = join(root, "artifacts", "phase-2");
const scratch = join(root, ".local", "pw-temp");
mkdirSync(scratch, { recursive: true });
const env = {
  ...process.env,
  PLAYWRIGHT_BROWSERS_PATH: join(root, ".local", "pw-browsers"),
  TEMP: scratch,
  TMP: scratch,
  TMPDIR: scratch,
};
const modes = {
  advanced: [],
  concurrency: ["--project=last-unit", "--project=contention"],
  recovery: ["--project=recovery"],
  boundary: ["--project=boundary"],
  "cross-browser": ["--project=smoke-*"],
  mobile: ["--project=mobile-*"],
  accessibility: ["--project=accessibility"],
  corrected: ["--project=corrected"],
  diagnostic: [],
  all: [],
  api: ["--project=api"],
  e2e: ["--project=chromium"],
  smoke: ["--grep", "@smoke"],
  db: ["--grep", "@db"],
};
let args;
if (mode === "install") args = ["install", "chromium", ...extra];
else if (mode === "report") {
  const latest = (existsSync(output) ? readdirSync(output) : [])
    .sort()
    .reverse()
    .find(
      (n) =>
        !n.includes("-diagnostic-") &&
        !n.includes("-metadata-") &&
        existsSync(join(output, n, "html", "index.html")),
    );
  if (!extra[0] && !latest)
    throw Error("Run a suite to generate the HTML report first.");
  args = [
    "show-report",
    extra[0] ? resolve(extra[0]) : join(output, latest, "html"),
    "--host",
    "127.0.0.1",
  ];
} else if (mode === "trace") args = ["show-trace", ...extra];
else {
  if (!Object.hasOwn(modes, mode)) throw Error("Unknown test suite.");
  env.CF_RUN_ID =
    new Date().toISOString().replace(/[:.]/g, "-") +
    "-" +
    mode +
    "-" +
    randomUUID().slice(0, 8);
  env.CF_SUITE = mode;
  if (process.env.CF_GATE_RUN)
    env.CF_RUN_ID = process.env.CF_GATE_RUN + "-" + mode;
  env.CF_PHASE = [
    "advanced",
    "concurrency",
    "recovery",
    "boundary",
    "cross-browser",
    "mobile",
    "accessibility",
    "corrected",
  ].includes(mode)
    ? "3"
    : "2";
  args = ["test", ...modes[mode], ...extra];
}
const result = spawnSync(
  process.execPath,
  ["node_modules/playwright/cli.js", ...args],
  { env, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
