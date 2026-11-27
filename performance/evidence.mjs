import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const date = z.iso.datetime();
const nonnegative = z.number().nonnegative();
const rate = nonnegative.max(1);
const count = z.int().nonnegative();
const scenario = z.enum([
  "smoke",
  "load",
  "stress",
  "spike",
  "transactions",
  "threshold-probe",
]);
const idSchema = z.string().regex(/^[0-9TZa-z-]+[a-f0-9]{8}$/);
const latency = z.strictObject({
  avg: nonnegative,
  med: nonnegative,
  "p(90)": nonnegative,
  "p(95)": nonnegative,
  "p(99)": nonnegative,
});
const stage = z.strictObject({
  duration: z.string().regex(/^\d+s$/),
  target: count.max(50),
});
const schedule = z.discriminatedUnion("executor", [
  z.strictObject({
    executor: z.literal("constant-vus"),
    vus: count.max(2),
    duration: z.string(),
    gracefulStop: z.string(),
  }),
  z.strictObject({
    executor: z.literal("ramping-vus"),
    startVUs: count,
    stages: z.array(stage).min(1),
    gracefulRampDown: z.string(),
    gracefulStop: z.string(),
  }),
  z.strictObject({
    executor: z.literal("per-vu-iterations"),
    vus: count.max(20),
    iterations: z.literal(1),
    maxDuration: z.string(),
    gracefulStop: z.string(),
  }),
]);
const invariantSchema = z
  .object(
    Object.fromEntries(
      [
        "foreignKeyViolations",
        "violations",
        "orders",
        "payments",
        "cartItems",
        "idempotencyRecords",
        "orderItems",
        "distinctOrderBuyers",
        "declinedPayments",
        "notebookUnitsSold",
        "orderTotalIdr",
        "initialStock",
        "remainingStock",
      ].map((key) => [key, count.optional()]),
    ),
  )
  .extend({
    integrity: z.string(),
    foreignKeyViolations: count,
    violations: count,
    orders: count,
    payments: count,
    cartItems: count,
  })
  .strict();
const runSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: idSchema,
  scenario,
  startedAt: date,
  finishedAt: date,
  k6: z.string().regex(/^k6(?:\.exe)? v\d/),
  application: z.strictObject({
    version: z.string(),
    commit: z
      .string()
      .regex(/^[a-f0-9]{40,64}$/)
      .nullable(),
    mode: z.literal("compiled"),
    bundleSha256: z.record(
      z.enum(["app", "auth", "commerce", "contracts", "db", "seed"]),
      sha,
    ),
  }),
  environment: z.strictObject({
    platform: z.string(),
    release: z.string(),
    arch: z.string(),
    node: z.string(),
    logicalCpus: count,
    cpu: z.string().optional(),
    memoryBytes: nonnegative,
    businessClock: z.string(),
  }),
  config: z.strictObject({
    name: scenario.optional(),
    peakVus: count.min(1).max(50),
    pauseMs: count,
    schedule,
  }),
  workloadSha256: z
    .record(z.string().regex(/^[a-z]+\.(js|mjs)$/), sha)
    .optional(),
  database: z.strictObject({
    developmentBefore: sha.nullable(),
    developmentAfter: sha.nullable(),
    removed: z.boolean(),
    invariants: invariantSchema.optional(),
  }),
  process: z.strictObject({
    pid: count.optional(),
    port: count.max(65535).optional(),
    ready: z.boolean().optional(),
    exited: z.boolean(),
  }),
  exitCode: z.int().nullable(),
  signal: z.string().nullable().optional(),
  status: z.enum(["passed", "threshold-failed", "execution-error"]),
});
const metricSchema = z.strictObject({
  durationMs: z.number().positive(),
  requests: count,
  requestsPerSecond: nonnegative,
  httpRequestsIncludingReadiness: count,
  unexpectedErrorRate: rate,
  unexpectedErrors: count,
  businessCheckRate: rate,
  businessPassed: count,
  businessFailed: count,
  expectedDeclineResponses: count,
  latencyMs: latency,
  endpointLatencyMs: latency,
  endpointScope: z.enum(["catalog", "checkout-create-and-replay"]),
  thresholds: z
    .array(
      z.strictObject({
        metric: z.string(),
        expression: z.string(),
        passed: z.boolean(),
      }),
    )
    .min(3),
});
const evidenceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  runs: z
    .array(
      z.strictObject({
        run: runSchema,
        metrics: metricSchema.nullable(),
        source: z.strictObject({
          run: z.string(),
          runSha256: sha,
          summary: z.string().nullable(),
          summarySha256: sha.nullable(),
        }),
      }),
    )
    .min(1),
});
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const hash = (path) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
function collect(id) {
  idSchema.parse(id);
  const folder = "artifacts/phase-4/" + id;
  const runPath = folder + "/run.json",
    summaryPath = folder + "/k6-summary.json";
  const { error, ...run } = read(runPath);
  // Raw errors remain in the local run directory.
  if (error && run.status !== "execution-error")
    throw Error("Unexpected error in a completed execution.");
  runSchema.parse(run);
  assert.equal(run.id, id);
  const source = {
    run: runPath,
    runSha256: hash(runPath),
    summary: null,
    summarySha256: null,
  };
  if (!existsSync(summaryPath)) return { run, source, metrics: null };
  source.summary = summaryPath;
  source.summarySha256 = hash(summaryPath);
  const report = read(summaryPath);
  const raw = report.metrics;
  const samples = raw.commerce_requests?.values;
  if (!samples?.count && run.status === "execution-error")
    return { run, source, metrics: null };
  const transactional = run.scenario === "transactions";
  const endpoint =
    raw[
      transactional ? "commerce_checkout_latency" : "commerce_product_latency"
    ];
  const business = raw.commerce_business_checks.values;
  const errorRate = raw.commerce_unexpected_errors.values;
  const thresholds = Object.entries(raw).flatMap(([metric, data]) =>
    Object.entries(data.thresholds ?? {}).map(([expression, row]) => ({
      metric,
      expression,
      passed: row.ok,
    })),
  );
  return {
    run,
    source,
    metrics: {
      durationMs: report.state.testRunDurationMs,
      requests: samples.count,
      requestsPerSecond: samples.rate,
      httpRequestsIncludingReadiness: raw.http_reqs.values.count,
      unexpectedErrorRate: errorRate.rate,
      unexpectedErrors: errorRate.passes,
      businessCheckRate: business.rate,
      businessPassed: business.passes,
      businessFailed: business.fails,
      expectedDeclineResponses:
        raw.commerce_expected_declines?.values.count ?? 0,
      latencyMs: raw.commerce_latency.values,
      endpointLatencyMs: endpoint.values,
      endpointScope: transactional ? "checkout-create-and-replay" : "catalog",
      thresholds,
    },
  };
}
export function validate(value, requireSources = false) {
  const evidence = evidenceSchema.parse(value);
  assert.equal(
    new Set(evidence.runs.map((row) => row.run.id)).size,
    evidence.runs.length,
  );
  for (const { run, source, metrics: m } of evidence.runs) {
    assert.ok(Date.parse(run.finishedAt) >= Date.parse(run.startedAt));
    assert.equal(
      run.id.slice(0, -9),
      run.startedAt.replace(/[:.]/g, "-") + "-" + run.scenario,
    );
    assert.ok(!run.config.name || run.config.name === run.scenario);
    const folder = "artifacts/phase-4/" + run.id;
    assert.equal(source.run, folder + "/run.json");
    assert.equal(
      source.summary,
      source.summarySha256 ? folder + "/k6-summary.json" : null,
    );
    if (requireSources || existsSync(source.run))
      assert.ok(
        isDeepStrictEqual(collect(run.id), { run, source, metrics: m }),
        "Portable record differs from raw sources.",
      );
    if (run.status === "execution-error") continue;
    assert.ok(m?.requests > 0);
    assert.ok(run.process.ready && run.process.exited && run.database.removed);
    assert.equal(run.database.developmentBefore, run.database.developmentAfter);
    assert.equal(run.database.invariants.integrity, "ok");
    assert.equal(
      run.database.invariants.foreignKeyViolations +
        run.database.invariants.violations,
      0,
    );
    assert.equal(m.businessPassed + m.businessFailed, m.requests);
    assert.equal(m.httpRequestsIncludingReadiness, m.requests + 1);
    assert.ok(
      Math.abs(m.requestsPerSecond - (m.requests * 1000) / m.durationMs) <
        0.0001,
    );
    assert.ok(
      Math.abs(m.unexpectedErrorRate - m.unexpectedErrors / m.requests) < 1e-10,
    );
    assert.ok(
      Math.abs(m.businessCheckRate - m.businessPassed / m.requests) < 1e-10,
    );
    const transaction = run.scenario === "transactions";
    const endpoint = transaction
      ? "commerce_checkout_latency"
      : "commerce_product_latency";
    const expectations = [
      ["commerce_unexpected_errors", "rate<0.01", m.unexpectedErrorRate < 0.01],
      ["commerce_business_checks", "rate>0.99", m.businessCheckRate > 0.99],
      [
        endpoint,
        transaction ? "p(95)<1000" : "p(95)<500",
        m.endpointLatencyMs["p(95)"] < (transaction ? 1000 : 500),
      ],
    ];
    if (run.scenario === "threshold-probe")
      expectations.push([endpoint, "p(95)<0", false]);
    assert.equal(m.thresholds.length, expectations.length);
    for (const [metric, expression, passed] of expectations)
      assert.equal(
        m.thresholds.find(
          (t) => t.metric === metric && t.expression === expression,
        )?.passed,
        passed,
      );
    const passed = m.thresholds.every((t) => t.passed);
    assert.equal(run.status, passed ? "passed" : "threshold-failed");
    assert.equal(run.exitCode, passed ? 0 : 99);
  }
  return evidence;
}
export function generate(path, ids) {
  const evidence = validate({ schemaVersion: 1, runs: ids.map(collect) }, true);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(evidence, null, 2) + "\n");
  return evidence;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [
    command = "validate",
    path = "docs/evidence/phase-4/runs.json",
    ...ids
  ] = process.argv.slice(2);
  if (command !== "generate" && command !== "validate")
    throw Error("Choose generate or validate.");
  const result =
    command === "generate" ? generate(path, ids) : validate(read(path));
  console.table(
    result.runs.map(({ run, metrics }) => ({
      scenario: run.scenario,
      status: run.status,
      exit: run.exitCode,
      vus: run.config.peakVus,
      requests: metrics?.requests,
      rps: metrics?.requestsPerSecond.toFixed(2),
      p95ms: metrics?.latencyMs["p(95)"].toFixed(2),
      errorRate: metrics?.unexpectedErrorRate,
      checkRate: metrics?.businessCheckRate,
    })),
  );
}
