import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { read, plans, scenarios } from "../ci/gate.mjs";
import {
  audit,
  browsers,
  canonical,
  context,
  coverage,
  date,
  functionalRequirement,
  id,
  instance,
  integer,
  inventory,
  label,
  num,
  one,
  runId,
  source,
  states,
  token,
  totals,
  unique,
  version,
} from "./model.mjs";

const historical = (phase) => "docs/evidence/phase-" + phase + "/";
const local = (node, platform, arch, commit = null) =>
  context({ environment: "local", node, platform, arch, commit });
const knownProjects = [
  "api",
  "chromium",
  "last-unit",
  "contention",
  "recovery",
  "boundary",
  "smoke-chromium",
  "smoke-firefox",
  "smoke-webkit",
  "mobile-390",
  "mobile-360",
  "accessibility",
  "corrected",
];
const projectGroups = {
  all: ["api", "chromium"],
  advanced: knownProjects.slice(2),
};
function regression(run, cases, rows, audits, sources, tools) {
  const known = new Set(cases.map((c) => c.id));
  assert.ok(
    rows.every((r) => known.has(r.id)),
    "Execution refers to an unknown logical case.",
  );
  const counts = totals(rows);
  return {
    ...run,
    kind: "regression",
    inventory: cases,
    instances: rows,
    totals: counts,
    sources,
    tools,
    requirements: coverage(cases, rows, run.status === "passed"),
    browsers: browsers(rows),
    accessibility: audits,
  };
}
function tool(name, value) {
  return { name, version: version(value) };
}
export function history() {
  const p2 = historical(2),
    p3 = historical(3),
    p4 = historical(4);
  const old = read(p2 + "execution.json");
  const oldCases = inventory(read(p2 + "inventory.json"));
  const oldRows = old.results.map((c) =>
    instance(
      c,
      {
        API: "api",
        "UI/E2E": "chromium",
        Unit: "vitest",
        Integration: "vitest",
      }[oldCases.find((x) => x.id === c.id)?.level],
    ),
  );
  const oldSources = [
    "execution.json",
    "inventory.json",
    "requirements.json",
    "runs.json",
  ].map((f) => source(p2 + f));
  const earlier = regression(
    {
      id: runId(old.runs.playwright.directory),
      status: one(old.runs.playwright.status, ["passed", "failed"]),
      startedAt: date(old.runs.playwright.startedAt),
      finishedAt: new Date(
        Date.parse(old.runs.playwright.startedAt) +
          num(old.runs.playwright.durationMs),
      ).toISOString(),
      context: local(
        old.environment.node,
        old.environment.platform,
        old.environment.arch,
      ),
    },
    oldCases,
    oldRows,
    [],
    oldSources,
    [
      tool("playwright", old.runs.playwright.version),
      tool("vitest", old.runs.vitest.version),
    ],
  );
  assert.equal(
    oldRows.length,
    old.runs.playwright.stats.expected +
      old.runs.playwright.stats.skipped +
      old.runs.playwright.stats.unexpected +
      old.runs.playwright.stats.flaky +
      oldRows.filter((r) => r.project === "vitest").length,
  );
  const earlierReview = read(p2 + "requirements.json");
  for (const record of earlier.requirements.results)
    if (
      earlierReview.find((r) => r.id === record.id)?.disposition === "partial"
    ) {
      record.status = "partial";
      earlier.requirements.counts.verified--;
      if (record.risk === "critical")
        earlier.requirements.counts.criticalVerified--;
    }
  const current = read(p3 + "executions.json");
  const cases = inventory(read(p3 + "inventory.json"));
  const rows = current.instances.map((c) => instance(c));
  const sources = [
    "executions.json",
    "inventory.json",
    "requirements.json",
    "observations.json",
  ]
    .map((f) => source(p3 + f))
    .concat(current.sources.map((s) => source(s.path, s.sha256)));
  const gate = current.gate;
  assert.equal(current.schemaVersion, 1);
  assert.equal(current.logicalCases, cases.length);
  assert.equal(current.distinctExecuted, totals(rows).uniqueExecuted);
  const advanced = regression(
    {
      id: runId(gate.run),
      status: one(gate.status, ["passed", "failed"]),
      startedAt: date(gate.startedAt),
      finishedAt: date(gate.finishedAt),
      context: local(gate.node, gate.platform, gate.arch, gate.commit),
    },
    cases,
    rows,
    audit(current.instances),
    sources,
    [
      tool("playwright", current.playwright),
      tool("axe", current.axe),
      tool(
        "vitest",
        current.sources.find((s) => s.path.endsWith("-vitest/results.json"))
          .version,
      ),
    ],
  );
  const prereq = read(p3 + "requirements.json");
  assert.equal(prereq.schemaVersion, 1);
  assert.equal(
    prereq.metrics.fullyVerified,
    advanced.requirements.counts.verified,
  );
  assert.equal(
    prereq.metrics.criticalFullyVerified,
    advanced.requirements.counts.criticalVerified,
  );
  const rawDefects = read(p3 + "defects.json");
  assert.equal(rawDefects.schemaVersion, 1);
  const genuine = rawDefects.defects
    .filter((r) => r.classification === "genuine")
    .map((r) => ({
      id: token(r.id, /^A11Y-\d{3}$/),
      classification: "genuine",
      title: r.title,
      status: one(r.status, ["fixed and verified", "open or unverified"]),
      tests: r.tests.map(id),
      requirements: r.requirements.map(functionalRequirement),
      affectedAudits: r.failureEvidence.map((e) => ({
        id: id(e.id),
        run: runId(e.run),
        rule: label(e.rule),
      })),
      source: source(p3 + "defects.json"),
    }));
  const historicalSeeded = rawDefects.defects.filter(
    (r) => r.classification === "intentionally seeded",
  );
  assert.equal(
    genuine.length + historicalSeeded.length,
    rawDefects.defects.length,
  );
  const investigations = read(p3 + "investigations.json");
  assert.equal(investigations.schemaVersion, 1);
  const historySource = source(p3 + "investigations.json");
  const before = investigations.accessibility;
  const investigationRuns = investigations.history.map((r) => ({
    id: runId(r.run),
    kind: "investigation",
    suite: label(r.suite),
    status: one(r.status, ["passed", "failed", "timedout", "interrupted"]),
    startedAt: date(r.startedAt),
    finishedAt: new Date(
      Date.parse(r.startedAt) + num(r.durationMs),
    ).toISOString(),
    context: advanced.context,
    sources: [historySource],
    counts: Object.fromEntries(
      states
        .filter((s) => Object.hasOwn(r.counts, s))
        .map((s) => [s, integer(r.counts[s])]),
    ),
  }));
  const performanceFile = p4 + "runs.json",
    perf = read(performanceFile);
  assert.equal(perf.schemaVersion, 1);
  return {
    runs: [
      earlier,
      advanced,
      ...investigationRuns,
      ...perf.runs.map((r) => performance(r, null, source(performanceFile))),
      {
        id: runId(rawDefects.batch),
        kind: "seeded",
        status: historicalSeeded.every(
          (r) => r.status === "detected and corrected variant verified",
        )
          ? "passed"
          : "failed",
        startedAt: date(
          gate.steps.find((s) => s.step === "test:defects").startedAt,
        ),
        finishedAt: date(gate.finishedAt),
        context: advanced.context,
        sources: [source(p3 + "defects.json")],
        tools: [tool("playwright", current.playwright)],
        detections: seeded(
          historicalSeeded.map((r) => ({
            id: r.id,
            test: r.tests[0],
            classification: r.classification,
            runs: [r.failureEvidence, r.regressionEvidence],
          })),
        ),
      },
    ],
    genuine,
    accessibilityHistory: [
      {
        id: runId(before.run),
        startedAt: date(before.startedAt),
        context: advanced.context,
        source: historySource,
        audits: audit(
          before.cases.map((c) => ({ ...c, project: "accessibility" })),
        ),
      },
    ],
  };
}
function trend(values) {
  const out = Object.fromEntries(
    ["avg", "med", "p(90)", "p(95)", "p(99)"].map((k) => [k, num(values[k])]),
  );
  assert.ok(
    out.med <= out["p(90)"] &&
      out["p(90)"] <= out["p(95)"] &&
      out["p(95)"] <= out["p(99)"],
    "Invalid latency percentiles.",
  );
  return out;
}
export function performance({ run: r, metrics: m, source: s }, origin, index) {
  const scenario = one(r.scenario, ["smoke", ...scenarios, "threshold-probe"]);
  const status = one(r.status, [
    "passed",
    "threshold-failed",
    "execution-error",
  ]);
  assert.equal(r.schemaVersion, 1);
  if (status !== "execution-error") {
    assert.ok(m?.requests > 0 && r.database.removed && r.process.exited);
    assert.equal(r.database.developmentBefore, r.database.developmentAfter);
    assert.equal(m.businessPassed + m.businessFailed, m.requests);
    assert.equal(r.exitCode, status === "passed" ? 0 : 99);
    assert.equal(
      m.thresholds.every((t) => t.passed),
      status === "passed",
    );
  }
  const schedule = r.config.schedule;
  const selected = one(schedule.executor, [
    "constant-vus",
    "ramping-vus",
    "per-vu-iterations",
  ]);
  const idle = (part) => token(part, /^\d+s$/);
  const scheduleSummary =
    selected === "ramping-vus"
      ? {
          executor: selected,
          startVUs: integer(schedule.startVUs),
          stages: schedule.stages.map((s) => ({
            duration: idle(s.duration),
            target: integer(s.target),
          })),
        }
      : selected === "constant-vus"
        ? {
            executor: selected,
            vus: integer(schedule.vus),
            duration: idle(schedule.duration),
          }
        : {
            executor: selected,
            vus: integer(schedule.vus),
            iterations: integer(schedule.iterations),
            maxDuration: idle(schedule.maxDuration),
          };
  return {
    id: runId(r.id),
    kind: scenario === "threshold-probe" ? "threshold-probe" : "performance",
    scenario,
    status,
    exitCode: r.exitCode === null ? null : integer(r.exitCode),
    startedAt: date(r.startedAt),
    finishedAt: date(r.finishedAt),
    context:
      origin ??
      local(
        r.environment.node,
        r.environment.platform,
        r.environment.arch,
        r.application.commit,
      ),
    application: {
      version: version(r.application.version),
      mode: one(r.application.mode, ["compiled"]),
    },
    tools: [
      tool(
        "k6",
        token(r.k6, /^k6(?:\.exe)? v\d+\.\d+\.\d+ \(.+\)$/).match(
          /v\d+\.\d+\.\d+/,
        )[0],
      ),
    ],
    sources: [
      source(s.run, s.runSha256),
      ...(s.summary ? [source(s.summary, s.summarySha256)] : []),
      ...(index ? [index] : []),
    ],
    workload: {
      peakVus: integer(r.config.peakVus),
      pauseMs: integer(r.config.pauseMs),
      schedule: scheduleSummary,
    },
    isolation: {
      databaseRemoved: r.database.removed === true,
      listenerExited: r.process.exited === true,
      developmentPreserved:
        r.database.developmentBefore === r.database.developmentAfter,
      sql: r.database.invariants
        ? {
            integrity: one(r.database.invariants.integrity, ["ok"]),
            foreignKeyViolations: integer(
              r.database.invariants.foreignKeyViolations,
            ),
            violations: integer(r.database.invariants.violations),
            orders: integer(r.database.invariants.orders),
            payments: integer(r.database.invariants.payments),
            initialStock: r.database.invariants.initialStock ?? null,
            remainingStock: r.database.invariants.remainingStock ?? null,
          }
        : null,
    },
    metrics: m
      ? {
          durationMs: num(m.durationMs),
          requests: integer(m.requests),
          requestsPerSecond: num(m.requestsPerSecond),
          unexpectedErrorRate: num(m.unexpectedErrorRate, 1),
          businessCheckRate: num(m.businessCheckRate, 1),
          expectedDeclineResponses: integer(m.expectedDeclineResponses),
          latencyMs: trend(m.latencyMs),
          endpointLatencyMs: trend(m.endpointLatencyMs),
          endpointScope: one(m.endpointScope, [
            "catalog",
            "checkout-create-and-replay",
          ]),
          thresholds: m.thresholds.map((t) => ({
            metric: one(t.metric, [
              "commerce_unexpected_errors",
              "commerce_business_checks",
              "commerce_checkout_latency",
              "commerce_product_latency",
            ]),
            expression: one(t.expression, [
              "rate<0.01",
              "rate>0.99",
              "p(95)<1000",
              "p(95)<500",
              "p(95)<0",
            ]),
            passed: t.passed === true,
          })),
        }
      : null,
  };
}
export function seeded(results) {
  const catalog = read("defects/catalog.json").filter(
    (x) => x.classification === "intentionally seeded",
  );
  return unique(
    results.map((result) => {
      assert.equal(result.classification, "intentionally seeded");
      const item = catalog.find((x) => x.id === result.id);
      assert.ok(item && item.tests.includes(result.test));
      assert.equal(result.runs.length, 2);
      const variants = result.runs.map((r, i) => {
        const mode = one(r.mode, i === 0 ? ["faulty"] : ["corrected"]);
        const status = one(
          r.status,
          mode === "faulty"
            ? [
                "defect detected as expected",
                "defect not detected",
                "incorrect failure reason",
                "environment failure",
              ]
            : [
                "corrected variant passed",
                "corrected variant failed",
                "environment failure",
              ],
        );
        const observation = r.observation
          ? {
              metric: one(r.observation.metric, [
                "discount-cap",
                "approved-replay-status",
                "stock-deduction",
              ]),
              expected: num(r.observation.expected),
              actual: num(r.observation.actual),
            }
          : null;
        if (status === "defect detected as expected") {
          assert.equal(r.exit, 1);
          assert.ok(observation && observation.actual !== observation.expected);
          assert.equal(observation.metric, item.signature);
        }
        if (status === "corrected variant passed") {
          assert.equal(r.exit, 0);
          assert.ok(observation && observation.actual === observation.expected);
          assert.equal(observation.metric, item.signature);
        }
        return {
          id: runId(r.run),
          mode,
          status,
          exitCode: r.exit === null ? null : integer(r.exit),
          observation,
        };
      });
      return {
        id: item.id,
        classification: "intentionally seeded",
        test: id(result.test),
        requirements: item.requirements.map(functionalRequirement),
        variants,
      };
    }),
    (r) => r.id,
  );
}
function checkXml(path, minimum) {
  const xml = readFileSync(path, "utf8");
  assert.ok(
    /<testsuites\b/.test(xml) && /<\/testsuites>\s*$/.test(xml),
    "Invalid JUnit report.",
  );
  assert.ok(
    (xml.match(/<testcase\b/g) ?? []).length >= minimum,
    "JUnit is missing execution cases.",
  );
}
export function playwright(run, suite) {
  const base =
    "artifacts/phase-" +
    (suite === "all" ? 2 : 3) +
    "/" +
    run +
    "-" +
    suite +
    "/";
  const summary = read(base + "summary.json"),
    raw = read(base + "results.json");
  assert.equal(summary.suite, suite);
  assert.deepEqual(
    [...summary.projects].sort(),
    [...projectGroups[suite]].sort(),
  );
  const rows = summary.cases.map((c) => instance(c));
  const counts = totals(rows);
  const runnerCases = [];
  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      for (const row of spec.tests) {
        const attempts = row.results
          .filter((r) => r.workerIndex >= 0 || r.status !== "skipped")
          .map((r) => ({
            retry: r.retry,
            status: r.status,
            durationMs: r.duration,
          }));
        const status =
          row.status === "flaky"
            ? "flaky"
            : (attempts.at(-1)?.status ??
              (row.expectedStatus === "skipped" ? "skipped" : "notExecuted"));
        runnerCases.push({
          title: spec.title.split(" ")[0],
          project: row.projectName,
          attempts,
          status,
          outcome: row.status,
        });
      }
    }
    (suite.suites ?? []).forEach(visit);
  }
  raw.suites.forEach(visit);
  for (const outcome of ["expected", "unexpected", "skipped", "flaky"])
    assert.equal(
      runnerCases.filter((r) => r.outcome === outcome).length,
      raw.stats[outcome],
    );
  const compare = (id, project, status, attempts) =>
    JSON.stringify([id, project, status, attempts]);
  assert.deepEqual(
    rows.map((r) => compare(r.id, r.project, r.status, r.attempts)).sort(),
    runnerCases
      .map((r) => compare(r.title, r.project, r.status, r.attempts))
      .sort(),
    "Playwright summary disagrees with runner cases.",
  );
  checkXml(base + "junit.xml", counts.executedInstances);
  assert.ok(
    existsSync(base + "html/index.html"),
    "Missing Playwright HTML report.",
  );
  if (summary.status === "passed") {
    assert.ok(
      rows.length > 0 && rows.every((r) => r.status === "passed" && r.cleaned),
      "Passing Playwright suite has missing, unclean or failing cases.",
    );
    assert.ok(
      summary.projects.every((p) => rows.some((r) => r.project === p)),
      "A browser or advanced project did not run.",
    );
  }
  return {
    status: one(summary.status, [
      "passed",
      "failed",
      "timedout",
      "interrupted",
    ]),
    rows,
    audits: audit(summary.cases),
    sources: [source(base + "summary.json"), source(base + "results.json")],
    tool: tool("playwright", summary.playwright),
  };
}
export function vitest(run) {
  const base = "artifacts/phase-2/" + run + "-vitest/";
  const raw = read(base + "results.json"),
    meta = read(base + "run.json");
  const rows = raw.testResults.flatMap((f) =>
    f.assertionResults.map((a) => {
      const status =
        { pending: "skipped", skipped: "skipped", todo: "notExecuted" }[
          a.status
        ] ?? a.status;
      return instance(
        {
          id: a.title.split(" ")[0],
          status,
          attempts: ["skipped", "notExecuted"].includes(status)
            ? []
            : [{ status, retry: 0, durationMs: a.duration }],
        },
        "vitest",
      );
    }),
  );
  const counts = totals(rows);
  assert.equal(rows.length, raw.numTotalTests);
  assert.equal(counts.outcomes.passed, raw.numPassedTests);
  assert.equal(counts.outcomes.failed, raw.numFailedTests);
  assert.equal(counts.outcomes.skipped, raw.numPendingTests);
  assert.equal(counts.outcomes.notExecuted, raw.numTodoTests);
  const passed = meta.exitCode === 0;
  assert.equal(passed, raw.success);
  if (passed)
    assert.ok(rows.length > 0 && rows.every((r) => r.status === "passed"));
  checkXml(base + "junit.xml", counts.executedInstances);
  return {
    status: passed ? "passed" : "failed",
    rows,
    audits: [],
    sources: [source(base + "results.json"), source(base + "run.json")],
    tool: tool("vitest", read("node_modules/vitest/package.json").version),
  };
}
export function activeRegression(gate, reports) {
  const inv = "artifacts/phase-5/" + gate.run + "/inventory.json";
  const cases = existsSync(inv) ? inventory(read(inv)) : [];
  const baseline = inventory(read(historical(3) + "inventory.json"));
  if (gate.status === "passed")
    assert.ok(
      baseline.every((b) => cases.some((c) => c.id === b.id)),
      "A preserved logical case is missing.",
    );
  const rows = reports.flatMap((r) => r.rows);
  const ids = new Set(cases.map((x) => x.id));
  if (!cases.length) assert.equal(rows.length, 0);
  assert.ok(rows.every((r) => ids.has(r.id)));
  const report = regression(
    {
      id: gate.run,
      status: gate.status,
      startedAt: gate.startedAt,
      finishedAt: gate.finishedAt,
      context: gate.provenance,
    },
    cases,
    rows,
    reports.flatMap((r) => r.audits),
    reports
      .flatMap((r) => r.sources)
      .concat(existsSync(inv) ? [source(inv)] : []),
    Array.from(new Map(reports.map((r) => [r.tool.name, r.tool])).values()),
  );
  if (gate.status === "passed") {
    assert.equal(reports.length, 3);
    assert.equal(report.totals.uniqueExecuted, cases.length);
    assert.equal(
      report.requirements.counts.criticalVerified,
      canonical.filter((r) => r.risk === "critical").length,
    );
  }
  return report;
}
export function gateRecord(g) {
  assert.equal(g.schemaVersion, 1);
  const planned = plans[g.mode];
  assert.ok(planned, "Unknown gate mode.");
  const steps = g.steps.map((s, i) => {
    assert.equal(s.name, planned[i], "Gate steps out of order.");
    return {
      name: s.name,
      exit: s.exit === null ? null : integer(s.exit),
      startedAt: date(s.startedAt),
      finishedAt: date(s.finishedAt),
      reportId: s.reportId ? runId(s.reportId) : null,
    };
  });
  const status = one(g.status, ["passed", "failed", "incomplete"]);
  if (status === "passed") {
    assert.ok(
      steps.length === planned.length && steps.every((s) => s.exit === 0),
    );
    assert.equal(g.isolation.before, g.isolation.after);
    assert.equal(g.isolation.casesBefore + g.isolation.casesAfter, 0);
  }
  return {
    run: runId(g.run),
    mode: g.mode,
    status,
    startedAt: date(g.startedAt),
    finishedAt: g.finishedAt ? date(g.finishedAt) : null,
    provenance: context(g.provenance),
    steps,
  };
}
