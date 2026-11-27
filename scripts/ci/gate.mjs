import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function executeGate(commands, execute, record) {
  let exit = 0;
  for (const name of commands) {
    const result = execute(name);
    record(name, result);
    exit ||= result.exit ?? 1;
    if (exit) break;
  }
  return exit;
}

export const hash = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
export const read = (path) => JSON.parse(readFileSync(path, "utf8"));
export const scenarios = ["load", "stress", "spike", "transactions"];
export const modes = ["functional", "performance", "seeded"];
export const gitCommit = () => {
  const result = spawnSync("git", ["rev-parse", "--verify", "HEAD"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return result.status === 0 ? result.stdout.trim() : null;
};
const gitHub = process.env.GITHUB_ACTIONS === "true";
export function provenance() {
  return {
    environment: gitHub ? "github-actions" : "local",
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    commit: gitCommit(),
    actions: gitHub
      ? {
          runId: process.env.GITHUB_RUN_ID,
          attempt: process.env.GITHUB_RUN_ATTEMPT,
          job: process.env.GITHUB_JOB,
          event: process.env.GITHUB_EVENT_NAME,
        }
      : null,
  };
}
function fingerprint() {
  return existsSync(".local/commerceflow-dev.sqlite")
    ? hash(".local/commerceflow-dev.sqlite")
    : null;
}
function countCases() {
  return existsSync(".local/automation-db")
    ? readdirSync(".local/automation-db").length
    : 0;
}
export const plans = {
  functional: [
    "lint",
    "typecheck",
    "build",
    "test:evidence",
    "test:metadata",
    "test:vitest",
    "test:automation",
    "test:advanced",
    "test:performance:smoke",
  ],
  performance: ["build", "performance-selection"],
  seeded: ["build", "test:defects"],
};
function runGate(mode) {
  if (!modes.includes(mode)) throw Error("Unknown gate.");
  const selection = process.env.CF_CI_WORKLOAD ?? "load";
  if (mode === "performance" && !scenarios.includes(selection))
    throw Error("Select an allowed performance workload.");
  const npm = process.env.npm_execpath;
  if (!npm) throw Error("Run the gate through npm.");
  const startedAt = new Date().toISOString();
  const run =
    startedAt.replace(/[:.]/g, "-") + "-ci-" + randomUUID().slice(0, 8);
  const root = "artifacts/phase-5";
  const dir = join(root, run);
  mkdirSync(dir, { recursive: true });
  const state = {
    schemaVersion: 1,
    mode,
    run,
    startedAt,
    finishedAt: null,
    provenance: provenance(),
    steps: [],
    selection: mode === "performance" ? selection : null,
    status: "incomplete",
    isolation: {
      before: fingerprint(),
      after: null,
      casesBefore: countCases(),
      casesAfter: null,
    },
  };
  const ledger = join(dir, "gate.json");
  const persist = () => {
    writeFileSync(ledger + ".tmp", JSON.stringify(state, null, 2) + "\n");
    renameSync(ledger + ".tmp", ledger);
  };
  persist();
  writeFileSync(
    join(root, mode + "-current.json"),
    JSON.stringify({ run }) + "\n",
  );
  let exit = executeGate(
    plans[mode],
    (name) => {
      const command =
        name === "performance-selection"
          ? "test:performance:" + selection
          : name;
      const args =
        mode === "performance" && name === "build" ? ["-w", "apps/api"] : [];
      const performance = command.startsWith("test:performance:");
      const env = { ...process.env, CF_GATE_RUN: run };
      for (const key of Object.keys(env))
        if (key.startsWith("CF_PERF_")) delete env[key];
      const time = new Date().toISOString();
      const logPath = join(dir, name.replaceAll(":", "-") + ".log");
      const log = openSync(logPath, "wx");
      let r;
      try {
        r = spawnSync(process.execPath, [npm, "run", command, ...args], {
          env,
          windowsHide: true,
          stdio: ["ignore", log, log],
        });
      } finally {
        closeSync(log);
      }
      let reportId = null;
      if (performance) {
        reportId =
          readFileSync(logPath, "utf8").match(
            /artifacts\/phase-4\/([0-9A-Za-z-]+)/,
          )?.[1] ?? null;
      }
      if (name === "test:advanced" && r.status !== 0) {
        // Forward only fixed checkout stages and numeric layout measurements.
        const log = readFileSync(logPath, "utf8").replace(/\r/g, "\n");
        const layoutFailures = log.matchAll(
          /^Mobile checkout failure \[(?:mobile-360|mobile-390)\] at (?:navigation|search|detail|cart|checkout|confirmation)(?: \(\d{2,4}\/\d{2,4} CSS px\))?$/gm,
        );
        for (const [failure] of layoutFailures) console.log(failure);
      }
      console.log(
        command +
          ": " +
          (r.status === null
            ? "runner interrupted or unavailable"
            : "exit " + r.status),
      );
      if (name === "test:metadata" && r.status === 0)
        copyFileSync(
          "artifacts/metadata/inventory.json",
          join(dir, "inventory.json"),
        );
      return {
        exit: r.status,
        signal: r.signal,
        reportId,
        startedAt: time,
        finishedAt: new Date().toISOString(),
      };
    },
    (name, result) => {
      state.steps.push({ name, ...result });
      persist();
    },
  );
  state.isolation.after = fingerprint();
  state.isolation.casesAfter = countCases();
  if (
    state.isolation.before !== state.isolation.after ||
    state.isolation.casesBefore ||
    state.isolation.casesAfter
  )
    exit ||= 1;
  state.finishedAt = new Date().toISOString();
  state.status = exit === 0 ? "passed" : "failed";
  persist();
  console.log("CI " + mode + " " + state.status + " ? " + ledger);
  process.exitCode = exit;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  runGate(process.argv[2]);
