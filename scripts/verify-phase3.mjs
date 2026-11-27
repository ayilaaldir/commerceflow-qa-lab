import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  copyFileSync,
  realpathSync,
  existsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { assemble } from "./phase3-evidence.mjs";
import { check } from "./check-traceability.mjs";
const startedAt = new Date().toISOString();
const run =
  startedAt.replace(/[:.]/g, "-") + "-gate-" + randomUUID().slice(0, 8);
const dir = join("artifacts", "phase-3", run);
mkdirSync(dir, { recursive: true });
function fingerprint() {
  const db = ".local/commerceflow-dev.sqlite";
  return existsSync(db)
    ? createHash("sha256").update(readFileSync(db)).digest("hex")
    : null;
}
function activeCases() {
  return existsSync(".local/automation-db")
    ? readdirSync(".local/automation-db").length
    : 0;
}
const gitRoot = spawnSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
});
const commit =
  gitRoot.status === 0 &&
  realpathSync(gitRoot.stdout.trim()) === realpathSync(".")
    ? spawnSync("git", ["rev-parse", "--verify", "HEAD"], {
        encoding: "utf8",
      }).stdout?.trim()
    : null;
const gate = {
  schemaVersion: 1,
  run,
  startedAt,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  commit: /^[0-9a-f]{40,64}$/.test(commit ?? "") ? commit : null,
  before: fingerprint(),
  initialCaseDirectories: activeCases(),
  steps: [],
};
const npm = process.env.npm_execpath;
if (!npm) throw Error("Use npm run verify:phase3.");
for (const step of [
  "lint",
  "typecheck",
  "build",
  "test:metadata",
  "test:vitest",
  "test:automation",
  "test:advanced",
  "test:defects",
]) {
  const start = Date.now();
  const r = spawnSync(process.execPath, [npm, "run", step], {
    stdio: "inherit",
    env: { ...process.env, CF_GATE_RUN: run },
  });
  gate.steps.push({
    step,
    startedAt: new Date(start).toISOString(),
    durationMs: Date.now() - start,
    exit: r.status,
  });
  if (r.status !== 0) break;
  if (step === "test:metadata")
    copyFileSync(
      "artifacts/metadata/inventory.json",
      join(dir, "inventory.json"),
    );
}
gate.finishedAt = new Date().toISOString();
gate.after = fingerprint();
gate.finalCaseDirectories = activeCases();
gate.status =
  gate.steps.length === 8 &&
  gate.steps.every((s) => s.exit === 0) &&
  gate.before === gate.after &&
  gate.initialCaseDirectories === 0 &&
  gate.finalCaseDirectories === 0
    ? "passed"
    : "failed";
writeFileSync(join(dir, "gate.json"), JSON.stringify(gate, null, 2) + "\n");
if (gate.status === "passed") {
  try {
    const evidence = assemble(run);
    check(evidence);
    console.log("Validated structured evidence in " + evidence);
  } catch (error) {
    gate.status = "failed";
    gate.evidenceError = error.message;
    writeFileSync(join(dir, "gate.json"), JSON.stringify(gate, null, 2) + "\n");
    console.error("Evidence validation failed:", error.message);
  }
}
console.log("Phase 3 gate " + gate.status + ": " + dir);
if (gate.status !== "passed") process.exitCode = 1;
