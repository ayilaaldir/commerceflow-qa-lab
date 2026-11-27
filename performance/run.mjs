import { fork, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { randomUUID, createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  openSync,
  closeSync,
  readdirSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { cpus, totalmem, release } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { casePath, newCase, removeCase } from "../tests/fixtures/paths.ts";
import { clock, workloadConfig, numberSetting } from "./config.mjs";

const scenario = process.argv[2] ?? "smoke";
const config = workloadConfig(scenario);
const participants = scenario === "transactions" ? config.peakVus : 0;
const port = numberSetting("CF_PERF_PORT", 0, 1024, 65535);
if ([4100, 5173].includes(port))
  throw Error("Choose a dedicated performance port.");
const toolDirectory = resolve(".local/k6");
const binary =
  (existsSync(toolDirectory) &&
    readdirSync(toolDirectory, { recursive: true })
      .filter((name) => /(^|[\\/])k6\.exe$/i.test(name))
      .map((name) => join(toolDirectory, name))[0]) ||
  "k6";
const version = spawnSync(binary, ["version"], {
  encoding: "utf8",
  windowsHide: true,
});
if (
  version.error ||
  version.status !== 0 ||
  !/^k6(?:\.exe)? v\d/.test(version.stdout)
)
  throw Error("Install the official k6 OSS binary or put k6 on PATH.");
const startedAt = new Date().toISOString();
const id =
  startedAt.replace(/[:.]/g, "-") +
  "-" +
  scenario +
  "-" +
  randomUUID().slice(0, 8);
const output = resolve("artifacts/phase-4", id);
mkdirSync(output, { recursive: true });
const summary = join(output, "k6-summary.json");
const hash = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const dev = ".local/commerceflow-dev.sqlite";
const fingerprint = () => (existsSync(dev) ? hash(dev) : null);
const commit = spawnSync("git", ["rev-parse", "--verify", "HEAD"], {
  encoding: "utf8",
  windowsHide: true,
});
const record = {
  schemaVersion: 1,
  id,
  scenario,
  startedAt,
  k6: version.stdout.trim(),
  application: {
    version: JSON.parse(readFileSync("package.json")).version,
    commit: commit.status === 0 ? commit.stdout.trim() : null,
    mode: "compiled",
    bundleSha256: Object.fromEntries(
      ["app", "auth", "commerce", "contracts", "db", "seed"].map((s) => [
        s,
        hash("apps/api/dist/" + s + ".js"),
      ]),
    ),
  },
  environment: {
    platform: process.platform,
    release: release(),
    arch: process.arch,
    node: process.version,
    logicalCpus: cpus().length,
    cpu: cpus()[0]?.model,
    memoryBytes: totalmem(),
    businessClock: clock,
  },
  config,
  database: { developmentBefore: fingerprint() },
  process: {},
  exitCode: null,
  workloadSha256: Object.fromEntries(
    ["workload.js", "transactions.js", "config.mjs"].map((file) => [
      file,
      hash("performance/" + file),
    ]),
  ),
};
const directory = newCase();
const controller = new AbortController();
const interrupt = () => controller.abort();
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);
let server, runner;
let fault;
function startCommand(file, args, options) {
  const child = spawn(file, args, options);
  return { child, done: once(child, "exit") };
}
async function stop(handle, graceful = false) {
  if (!handle) return;
  const { child, done } = handle;
  if (child.exitCode !== null || child.signalCode !== null || !child.pid)
    return;
  if (graceful && child.connected) child.disconnect();
  else child.kill();
  const timer = setTimeout(() => child.kill("SIGKILL"), 2000);
  try {
    await done;
  } finally {
    clearTimeout(timer);
  }
}
const log = openSync(join(output, "runner.log"), "w");
try {
  const child = fork(
    resolve("performance/server.mjs"),
    [directory, String(port), String(participants)],
    {
      execArgv: [],
      stdio: ["ignore", log, log, "ipc"],
      windowsHide: true,
    },
  );
  server = { child, done: once(child, "exit") };
  const ready = await Promise.race([
    once(child, "message", {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    }).then(([message]) => message),
    server.done.then(() => {
      throw Error("Dedicated API exited before readiness.");
    }),
  ]);
  if (ready.database !== casePath(directory) || ready.pid !== child.pid)
    throw Error("Dedicated API identity mismatch.");
  record.process.pid = child.pid;
  record.process.port = ready.port;
  const origin = "http://127.0.0.1:" + ready.port;
  const health = await fetch(origin + "/api/health", {
    headers: { "x-cf-performance-case": ready.identity },
    redirect: "error",
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
  });
  if (
    !health.ok ||
    health.headers.get("x-cf-performance-case") !== ready.identity ||
    (await health.json()).status !== "ok"
  )
    throw Error("Owned application readiness failed.");
  record.process.ready = true;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(path|systemroot|windir|temp|tmp|systemdrive|comspec|pathext|home|userprofile|ld_library_path)$/i.test(
        key,
      ),
    ),
  );
  env.K6_NO_USAGE_REPORT = "true";
  env.CF_PERFORMANCE_CONFIG = JSON.stringify({
    ...config,
    origin,
    identity: ready.identity,
    summary,
    sessions: ready.sessions,
  });
  runner = startCommand(
    binary,
    [
      "run",
      "--quiet",
      "--no-usage-report",
      "--config",
      resolve("performance/k6-config.json"),
      "performance/workload.js",
    ],
    {
      env,
      signal: controller.signal,
      stdio: ["ignore", log, log],
      windowsHide: true,
    },
  );
  [record.exitCode, record.signal] = await runner.done;
  const db = new DatabaseSync(casePath(directory), { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON");
    const count = (table) =>
      db.prepare("SELECT COUNT(*) n FROM " + table).get().n;
    const violations = db
      .prepare(readFileSync("tests/database/invariants.sql", "utf8"))
      .all();
    record.database.invariants = {
      integrity: db.prepare("PRAGMA integrity_check").get().integrity_check,
      foreignKeyViolations: db.prepare("PRAGMA foreign_key_check").all().length,
      violations: violations.length,
      orders: count("orders"),
      payments: count("payment_simulations"),
      cartItems: count("cart_items"),
      idempotencyRecords: count("idempotency_records"),
      orderItems: count("order_items"),
      distinctOrderBuyers: db
        .prepare("SELECT COUNT(DISTINCT user_id) n FROM orders")
        .get().n,
      declinedPayments: db
        .prepare(
          "SELECT COUNT(*) n FROM payment_simulations WHERE outcome='decline'",
        )
        .get().n,
      notebookUnitsSold: db
        .prepare(
          "SELECT COALESCE(SUM(quantity),0) n FROM order_items WHERE product_id=8",
        )
        .get().n,
      orderTotalIdr: db
        .prepare("SELECT COALESCE(SUM(total),0) n FROM orders")
        .get().n,
      initialStock: ready.initialStock,
      remainingStock: db.prepare("SELECT stock FROM products WHERE id=8").get()
        .stock,
    };
  } finally {
    db.close();
  }
  const invariant = record.database.invariants;
  const declines = Math.floor(participants / 4);
  const orders = participants - declines;
  if (
    invariant.integrity !== "ok" ||
    invariant.foreignKeyViolations ||
    invariant.violations ||
    invariant.orders !== orders ||
    invariant.distinctOrderBuyers !== orders ||
    invariant.orderItems !== orders ||
    invariant.orderTotalIdr !== 95000 * orders ||
    invariant.notebookUnitsSold !== orders ||
    invariant.remainingStock !== invariant.initialStock - orders ||
    invariant.payments !== participants ||
    invariant.idempotencyRecords !== participants ||
    invariant.cartItems !== declines ||
    invariant.declinedPayments !== declines
  )
    throw Error("Workload database invariants failed.");
} catch (error) {
  fault = error.name + ": " + error.message;
} finally {
  const cleanup = await Promise.allSettled([stop(runner), stop(server, true)]);
  record.process.exited = !!server && server.child.exitCode !== null;
  try {
    removeCase(directory);
    record.database.removed = true;
  } catch {
    record.database.removed = false;
  }
  closeSync(log);
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
  record.database.developmentAfter = fingerprint();
  record.finishedAt = new Date().toISOString();
  record.status =
    fault ||
    cleanup.some((r) => r.status === "rejected") ||
    !record.process.exited ||
    !record.database.removed ||
    record.database.developmentBefore !== record.database.developmentAfter ||
    !existsSync(summary)
      ? "execution-error"
      : record.exitCode === 0
        ? "passed"
        : record.exitCode === 99
          ? "threshold-failed"
          : "execution-error";
  if (fault) record.error = fault;
  writeFileSync(
    join(output, "run.json"),
    JSON.stringify(record, null, 2) + "\n",
  );
}
console.log(scenario + " " + record.status + " ? artifacts/phase-4/" + id);
if (record.status !== "passed")
  process.exitCode = record.status === "threshold-failed" ? 99 : 1;
