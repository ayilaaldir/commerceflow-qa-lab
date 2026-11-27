import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { generate } from "./evidence.mjs";

const npm = process.env.npm_execpath;
if (!npm) throw Error("Use npm run verify:phase4.");
function execute(args, options = {}) {
  const result = spawnSync(process.execPath, args, {
    encoding: "utf8",
    windowsHide: true,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}
for (const command of [["lint"], ["typecheck"], ["build", "-w", "apps/api"]]) {
  const result = execute([npm, "run", ...command], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const ids = [];
let failed = false;
for (const scenario of [
  "smoke",
  "load",
  "stress",
  "spike",
  "transactions",
  "threshold-probe",
]) {
  const result = execute(["performance/run.mjs", scenario]);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  const match = result.stdout.match(
    /artifacts\/phase-4\/([0-9TZa-z-]+[a-f0-9]{8})/,
  );
  if (!match) {
    failed = true;
    continue;
  }
  ids.push(match[1]);
  if (result.status !== (scenario === "threshold-probe" ? 99 : 0))
    failed = true;
}
if (ids.length) {
  const stamp =
    new Date().toISOString().replace(/[:.]/g, "-") +
    "-" +
    randomUUID().slice(0, 8);
  const path = "artifacts/phase-4/verification-" + stamp + "/runs.json";
  generate(path, ids);
  console.log("Validated Phase 4 evidence in " + path);
}
if (failed) process.exitCode = 1;
