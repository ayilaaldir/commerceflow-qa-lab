import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hash, modes, provenance, read, scenarios } from "../ci/gate.mjs";
import {
  activeRegression,
  gateRecord,
  history,
  performance,
  playwright,
  seeded,
  vitest,
} from "./inputs.mjs";
import {
  canonical,
  context,
  date,
  id,
  instance,
  integer,
  latest,
  num,
  one,
  runId,
  sanitize,
  source,
  totals,
  unique,
  verified,
  label,
  version,
} from "./model.mjs";

const root = "artifacts/phase-5";
const publicDir = root + "/public";
const diagnosticsDir = root + "/diagnostics";
const stageOutcomes = [
  "success",
  "failure",
  "cancelled",
  "skipped",
  "unavailable",
];
const kinds = [
  "regression",
  "performance",
  "threshold-probe",
  "seeded",
  "investigation",
  "job",
];
const standardStatuses = [
  "passed",
  "failed",
  "incomplete",
  "threshold-failed",
  "execution-error",
  "timedout",
  "interrupted",
];
function dataFile(dir, name, data) {
  const text = JSON.stringify(data, null, 2) + "\n";
  sanitize(text);
  writeFileSync(join(dir, name), text);
}
function ensureEmptyDirectory(dir) {
  mkdirSync(dir, { recursive: true });
  assert.equal(
    readdirSync(dir).length,
    0,
    "Evidence output directory already contains files. Choose a fresh output.",
  );
}
function issueList(preparation) {
  const issues = [];
  for (const [name, status] of Object.entries(preparation)) {
    one(status, stageOutcomes);
    if (status !== "success")
      issues.push({ stage: name, code: "step-" + status });
  }
  return issues;
}
async function collectCurrent(mode, mark, hosted) {
  const preparation = Object.fromEntries(
    [
      "node",
      "dependencies",
      ...(mode === "performance" ? [] : ["browsers"]),
      ...(mode === "seeded" ? [] : ["k6"]),
      "gate",
    ].map((key) => [
      key,
      process.env["CF_CI_" + key.toUpperCase()] ??
        (hosted ? "unavailable" : "skipped"),
    ]),
  );
  const origin = context(provenance());
  assert.equal(
    origin.environment,
    hosted ? "github-actions" : "local",
    "Evidence collection environment mismatch.",
  );
  const key = root + "/" + mode + "-current.json";
  const issues = hosted ? issueList(preparation) : [];
  if (!hosted)
    for (const key of Object.keys(preparation)) delete preparation[key];
  let gate = null,
    gateSource = null;
  if (existsSync(key)) {
    try {
      const run = runId(read(key).run);
      const pathname = root + "/" + run + "/gate.json";
      const raw = read(pathname);
      gate = gateRecord(raw);
      assert.equal(gate.mode, mode);
      assert.deepEqual(gate.provenance, origin);
      gateSource = source(pathname);
    } catch {
      gate = null;
      gateSource = null;
      issues.push({ stage: "gate", code: "invalid-or-missing-report" });
    }
  } else issues.push({ stage: "gate", code: "invalid-or-missing-report" });
  const records = [];
  const reports = [];
  const marked = (stage, fn) => {
    try {
      return fn();
    } catch {
      issues.push({ stage, code: "invalid-or-missing-report" });
      return null;
    }
  };
  if (gate && mode === "functional") {
    for (const [name, readReport] of [
      ["test:vitest", () => vitest(gate.run)],
      ["test:automation", () => playwright(gate.run, "all")],
      ["test:advanced", () => playwright(gate.run, "advanced")],
    ]) {
      const step = gate.steps.find((s) => s.name === name);
      if (!step) continue;
      const report = marked(name, () => {
        const value = readReport();
        assert.equal(value.status === "passed", step.exit === 0);
        return value;
      });
      if (report) reports.push({ stage: name, ...report });
    }
    const functionalStep = gate.steps.find((s) => s.name === "test:advanced");
    const functionalStatus =
      functionalStep?.exit === 0 && reports.length === 3
        ? "passed"
        : gate.steps.some(
              (s) => s.exit !== 0 && s.name !== "test:performance:smoke",
            )
          ? "failed"
          : "incomplete";
    const regression = marked("traceability", () =>
      activeRegression({ ...gate, status: functionalStatus }, reports),
    );
    if (regression) records.push(regression);
    else if (reports.length) {
      const partial = marked("traceability", () =>
        activeRegression({ ...gate, status: "incomplete" }, reports),
      );
      if (partial) records.push(partial);
    }
  }
  if (gate && mode === "seeded") {
    const step = gate.steps.find((s) => s.name === "test:defects");
    if (step) {
      const report = marked("test:defects", () => {
        const pathname =
          "artifacts/phase-3/" + gate.run + "-defects/detections.json";
        const batch = read(pathname);
        assert.equal(batch.schemaVersion, 1);
        assert.equal(batch.batch, gate.run + "-defects");
        const detections = seeded(batch.results);
        assert.equal(
          detections.length,
          read("defects/catalog.json").filter(
            (d) => d.classification === "intentionally seeded",
          ).length,
        );
        const passed = detections.every(
          (d) =>
            d.variants[0].status === "defect detected as expected" &&
            d.variants[1].status === "corrected variant passed",
        );
        assert.equal(step.exit === 0, passed);
        return {
          id: runId(batch.batch),
          kind: "seeded",
          status: passed ? "passed" : "failed",
          startedAt: date(batch.startedAt),
          finishedAt: step.finishedAt,
          context: origin,
          sources: [source(pathname)],
          tools: [
            {
              name: "playwright",
              version: read("node_modules/@playwright/test/package.json")
                .version,
            },
          ],
          detections,
        };
      });
      if (report) records.push(report);
    }
  }
  if (gate && mode !== "seeded") {
    const step = gate.steps.find(
      (s) =>
        s.name === "test:performance:smoke" ||
        s.name === "performance-selection",
    );
    if (step) {
      try {
        assert.ok(step.reportId);
        const { generate } = await import("../../performance/evidence.mjs");
        // Existing Phase 4 validator reconciles runner status, metrics, source digests and SQL cleanup.
        const bundle = generate(root + "/" + gate.run + "/k6-validated.json", [
          step.reportId,
        ]);
        const normalized = performance(bundle.runs[0], origin);
        const wanted =
          mode === "functional"
            ? "smoke"
            : one(
                read(root + "/" + gate.run + "/gate.json").selection,
                scenarios,
              );
        assert.equal(normalized.scenario, wanted);
        if (normalized.status !== "execution-error")
          assert.equal(normalized.exitCode, step.exit);
        assert.equal(normalized.status === "passed", step.exit === 0);
        records.push(normalized);
      } catch {
        issues.push({ stage: step.name, code: "invalid-or-missing-report" });
      }
    }
  }
  const status =
    gate?.status === "failed"
      ? "failed"
      : gate?.status === "passed" && !issues.length
        ? "passed"
        : "incomplete";
  if (
    (preparation.gate === "success" || gate?.status === "passed") &&
    status !== "passed"
  )
    mark();
  const time = new Date().toISOString();
  const jobId = hosted
    ? "job-" + origin.actions.runId + "-" + origin.actions.attempt + "-" + mode
    : "job-" + (gate?.run ?? time.replace(/[:.]/g, "-")) + "-" + mode;
  const row = {
    id: runId(jobId),
    kind: "job",
    mode,
    status,
    startedAt: gate?.startedAt ?? time,
    finishedAt: gate?.finishedAt ?? null,
    timestampBasis: gate ? "gate-start" : "collection",
    context: origin,
    sources: gateSource ? [gateSource] : [],
    preparation,
    steps: gate?.steps ?? [],
    issues,
  };
  records.push(row);
  return { records, reports, job: row };
}
function xmlEscape(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function secureText(path, text) {
  sanitize(text);
  writeFileSync(path, text);
}
function diagnostics(dir, current) {
  ensureEmptyDirectory(dir);
  dataFile(dir, "job.json", current.job);
  for (const record of current.records) {
    if (record.kind === "performance") dataFile(dir, "k6-summary.json", record);
    if (record.kind === "seeded") dataFile(dir, "seeded-results.json", record);
    if (record.kind === "regression")
      dataFile(dir, "requirements.json", record.requirements);
  }
  // Build views from allowlisted data. Native reports can embed credentials, source paths and attachments.
  for (const report of current.reports) {
    const name = {
      "test:vitest": "vitest",
      "test:automation": "playwright-ordinary",
      "test:advanced": "playwright-advanced",
    }[report.stage];
    const info = {
      schemaVersion: 1,
      status: report.status,
      sources: report.sources,
      tests: report.rows,
      totals: totals(report.rows),
    };
    dataFile(dir, name + ".json", info);
    const tests = report.rows.map((row) => {
      const failure = ["failed", "timedOut", "interrupted", "flaky"].includes(
        row.status,
      );
      const skipped = ["skipped", "notExecuted"].includes(row.status);
      return (
        '<testcase classname="' +
        xmlEscape(row.project) +
        '" name="' +
        row.id +
        " #" +
        row.repeat +
        '" time="' +
        row.attempts.reduce((n, a) => n + a.durationMs, 0) / 1000 +
        '">' +
        (failure
          ? '<failure type="' + row.status + '"/>'
          : skipped
            ? '<skipped message="' + row.status + '"/>'
            : "") +
        "</testcase>"
      );
    });
    const counts = info.totals.outcomes;
    secureText(
      join(dir, name + ".junit.xml"),
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites><testsuite name="' +
        name +
        '" tests="' +
        tests.length +
        '" failures="' +
        (counts.failed + counts.timedOut + counts.interrupted + counts.flaky) +
        '" skipped="' +
        (counts.skipped + counts.notExecuted) +
        '">' +
        tests.join("\n") +
        "</testsuite></testsuites>\n",
    );
    const htmlRows = report.rows
      .map(
        (row) =>
          "<tr><td>" +
          row.id +
          "</td><td>" +
          xmlEscape(row.project) +
          "</td><td>" +
          row.repeat +
          "</td><td>" +
          row.status +
          "</td><td>" +
          row.attempts.length +
          "</td></tr>",
      )
      .join("\n");
    secureText(
      join(dir, name + ".html"),
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
        name +
        " sanitized report</title><h1>" +
        name +
        " sanitized report</h1><p>Runner outcome " +
        report.status +
        "</p><table><thead><tr><th>Case</th><th>Project</th><th>Repeat</th><th>Status</th><th>Attempts</th></tr></thead><tbody>" +
        htmlRows +
        "</tbody></table></html>\n",
    );
  }
}
function keys(obj, allowed) {
  assert.ok(
    obj &&
      typeof obj === "object" &&
      Object.keys(obj).every((name) => allowed.includes(name)),
    "Unknown field in public evidence.",
  );
}
export function validateData(data) {
  keys(data, [
    "schemaVersion",
    "project",
    "runs",
    "genuineDefects",
    "accessibilityHistory",
    "latest",
  ]);
  assert.equal(data.schemaVersion, 1);
  keys(data.project, [
    "name",
    "system",
    "requirements",
    "criticalRequirements",
  ]);
  assert.equal(data.project.requirements, canonical.length);
  assert.equal(
    data.project.criticalRequirements,
    canonical.filter((r) => r.risk === "critical").length,
  );
  assert.ok(Array.isArray(data.runs) && data.runs.length > 0);
  for (const row of unique(data.runs, (r) => r.id)) {
    one(row.kind, kinds);
    runId(row.id);
    date(row.startedAt);
    one(row.status, standardStatuses);
    if (row.finishedAt) assert.ok(date(row.finishedAt) >= date(row.startedAt));
    assert.deepEqual(context(row.context), row.context);
    assert.ok(
      row.sources.length > 0 ||
        row.kind === "job" ||
        row.status === "incomplete" ||
        row.status === "failed",
    );
    for (const ref of row.sources)
      assert.deepEqual(source(ref.reference, ref.sha256), ref);
    for (const tool of row.tools ?? []) {
      keys(tool, ["name", "version"]);
      label(tool.name);
      version(tool.version);
    }
    if (row.kind === "regression") {
      keys(row, [
        "id",
        "kind",
        "status",
        "startedAt",
        "finishedAt",
        "context",
        "sources",
        "tools",
        "inventory",
        "instances",
        "totals",
        "requirements",
        "browsers",
        "accessibility",
      ]);
      const known = new Set(
        unique(row.inventory, (c) => id(c.id)).map((c) => c.id),
      );
      for (const c of row.inventory) {
        keys(c, ["id", "requirements", "level"]);
        assert.ok(
          c.requirements.every((req) => canonical.some((r) => r.id === req)),
        );
      }
      assert.ok(row.instances.every((c) => known.has(c.id)));
      for (const c of row.instances)
        assert.deepEqual(instance({ ...c, repeatIndex: c.repeat }), c);
      assert.deepEqual(totals(row.instances), row.totals);
      if (row.status === "passed")
        assert.ok(
          row.instances.length &&
            row.instances.every((c) => c.status === "passed"),
        );
      assert.equal(row.requirements.counts.total, canonical.length);
      for (const req of unique(row.requirements.results, (r) => r.id)) {
        const definition = canonical.find((r) => r.id === req.id);
        assert.equal(req.statement, definition.statement);
        assert.equal(req.risk, definition.risk);
        assert.ok(
          req.mapped.every((id) =>
            row.inventory.some(
              (c) => c.id === id && c.requirements.includes(req.id),
            ),
          ),
        );
        assert.ok(
          req.passing.every(
            (id) =>
              req.mapped.includes(id) &&
              row.instances.some((c) => c.id === id && c.status === "passed"),
          ),
        );
        one(req.status, ["failed", "unverified", "partial", verified]);
        if (req.status === verified)
          assert.ok(
            req.mapped.length > 0 &&
              req.failing.length === 0 &&
              req.mapped.every((id) => req.passing.includes(id)),
          );
      }
      assert.equal(row.requirements.results.length, canonical.length);
      const counts = row.requirements.counts,
        r = row.requirements.results;
      assert.deepEqual(counts, {
        total: r.length,
        mapped: r.filter((x) => x.mapped.length).length,
        passing: r.filter((x) => x.passing.length).length,
        verified: r.filter((x) => x.status === verified).length,
        critical: r.filter((x) => x.risk === "critical").length,
        criticalVerified: r.filter(
          (x) => x.risk === "critical" && x.status === verified,
        ).length,
      });
    }
    if (row.kind === "seeded")
      assert.ok(
        row.detections.every(
          (d) =>
            d.classification === "intentionally seeded" &&
            d.variants[0].mode === "faulty" &&
            d.variants[1].mode === "corrected",
        ),
      );
    if (row.kind === "performance" || row.kind === "threshold-probe") {
      assert.equal(
        row.kind === "threshold-probe",
        row.scenario === "threshold-probe",
      );
      if (row.metrics) {
        keys(row.metrics, [
          "durationMs",
          "requests",
          "requestsPerSecond",
          "businessCheckRate",
          "unexpectedErrorRate",
          "expectedDeclineResponses",
          "latencyMs",
          "endpointLatencyMs",
          "endpointScope",
          "thresholds",
        ]);
        integer(row.metrics.requests);
        num(row.metrics.requestsPerSecond);
        num(row.metrics.businessCheckRate, 1);
        num(row.metrics.unexpectedErrorRate, 1);
        num(row.metrics.durationMs);
        integer(row.metrics.expectedDeclineResponses);
        for (const sample of [
          row.metrics.latencyMs,
          row.metrics.endpointLatencyMs,
        ]) {
          const percentiles = ["med", "p(90)", "p(95)", "p(99)"];
          keys(sample, ["avg", ...percentiles]);
          num(sample.avg);
          const values = percentiles.map((p) => num(sample[p]));
          assert.ok(
            values.every((value, i) => i === 0 || values[i - 1] <= value),
          );
        }
        if (row.status === "passed" || row.status === "threshold-failed") {
          const success = row.status === "passed";
          assert.equal(row.exitCode, success ? 0 : 99);
          assert.ok(row.metrics.thresholds.length >= 3);
          assert.equal(
            row.metrics.thresholds.every((t) => t.passed === true),
            success,
          );
        }
      }
    }
  }
  assert.ok(data.genuineDefects.every((d) => d.classification === "genuine"));
  assert.deepEqual(data.latest, latest(data.runs));
  sanitize(JSON.stringify(data));
  return data;
}
export function validatePackage(dir) {
  const manifest = read(join(dir, "manifest.json"));
  assert.equal(manifest.schemaVersion, 1);
  date(manifest.generatedAt);
  assert.deepEqual(
    manifest.files.map((f) => f.path),
    ["data.json"],
  );
  assert.deepEqual(readdirSync(dir).sort(), ["data.json", "manifest.json"]);
  const path = join(dir, "data.json");
  assert.equal(hash(path), manifest.files[0].sha256);
  sanitize(readFileSync(join(dir, "manifest.json"), "utf8"));
  return validateData(read(path));
}
export async function generatePackage(
  dir,
  { mode, hosted = false, diagnosticsOutput = diagnosticsDir } = {},
) {
  const base = history();
  let invalid = false;
  const current = mode
    ? await collectCurrent(
        mode,
        () => {
          invalid = true;
        },
        hosted,
      )
    : null;
  const runs = [...base.runs, ...(current?.records ?? [])];
  const data = validateData({
    schemaVersion: 1,
    project: {
      name: "CommerceFlow QA Lab",
      system: "Synthetic commerce storefront and API",
      requirements: canonical.length,
      criticalRequirements: canonical.filter((r) => r.risk === "critical")
        .length,
    },
    runs,
    genuineDefects: base.genuine,
    accessibilityHistory: base.accessibilityHistory,
    latest: latest(runs),
  });
  ensureEmptyDirectory(dir);
  dataFile(dir, "data.json", data);
  dataFile(dir, "manifest.json", {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    files: [{ path: "data.json", sha256: hash(join(dir, "data.json")) }],
  });
  validatePackage(dir);
  if (current) diagnostics(diagnosticsOutput, current);
  return { data, invalid };
}
async function main() {
  const [command, arg, value, output] = process.argv.slice(2);
  if (command === "validate" || command === "review") {
    const data = validatePackage(arg ?? publicDir);
    if (command === "review") console.table(data.latest);
    console.log("Validated " + data.runs.length + " run records.");
    return;
  }
  assert.equal(command, "generate");
  const mode =
    arg === "--ci" || arg === "--local" ? one(value, modes) : undefined;
  const dir =
    arg === "--local"
      ? (output ?? publicDir)
      : mode
        ? publicDir
        : (arg ?? publicDir);
  const { data, invalid } = await generatePackage(dir, {
    mode,
    hosted: arg === "--ci",
    diagnosticsOutput:
      arg === "--local" && output ? output + "-diagnostics" : diagnosticsDir,
  });
  if (arg === "--ci" && process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, "ready=true\n");
  console.log(
    "Generated " + data.runs.length + " validated run records in " + dir,
  );
  if (invalid) {
    console.error(
      "The job reported success but required evidence is missing or inconsistent.",
    );
    process.exitCode = 1;
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  try {
    await main();
  } catch {
    console.error(
      "Evidence generation or validation failed. Review local input reports.",
    );
    process.exitCode = 1;
  }
