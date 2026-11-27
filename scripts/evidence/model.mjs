import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { hash, read } from "../ci/gate.mjs";

export const version = (value) =>
  token(value, /^(?:v)?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/);
export const id = (value) =>
  token(value, /^(?:API|E2E|UNIT|INT|CONC|A11Y|MOB|REG)-[A-Z]+-\d{3}$/);
export const runId = (value) => token(value, /^[A-Za-z0-9-]{4,120}$/);
export const label = (value) => token(value, /^[A-Za-z0-9-]{1,45}$/);
export const states = [
  "passed",
  "failed",
  "flaky",
  "skipped",
  "timedOut",
  "interrupted",
  "notExecuted",
];
export function token(value, pattern) {
  assert.ok(
    typeof value === "string" && pattern.test(value),
    "Invalid evidence identifier or value.",
  );
  return value;
}
export function num(value, max = Number.MAX_SAFE_INTEGER) {
  assert.ok(
    typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= max,
    "Invalid numeric evidence.",
  );
  return value;
}
export function integer(value) {
  assert.ok(Number.isInteger(num(value)), "Expected an evidence count.");
  return value;
}
export function date(value) {
  assert.ok(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T/.test(value) &&
      Number.isFinite(Date.parse(value)),
    "Invalid execution timestamp.",
  );
  return new Date(value).toISOString();
}
export function one(value, values) {
  assert.ok(values.includes(value), "Unexpected evidence classification.");
  return value;
}
export function unique(rows, key) {
  assert.equal(
    new Set(rows.map(key)).size,
    rows.length,
    "Duplicate evidence identity.",
  );
  return rows;
}
export function source(path, digest) {
  token(
    path,
    /^(?:docs\/evidence\/phase-[234]\/|artifacts\/phase-[2345]\/)(?:[\w.-]+\/)*[\w.-]+\.json$/,
  );
  assert.ok(
    !path.split("/").some((s) => s === ".." || s === "."),
    "Unsafe evidence reference.",
  );
  if (digest) token(digest, /^[a-f0-9]{64}$/);
  if (existsSync(path)) {
    const actual = hash(path);
    if (digest) assert.equal(actual, digest, "Source digest mismatch.");
    return { reference: path, sha256: actual };
  }
  assert.ok(
    digest && path.startsWith("artifacts/"),
    "Broken local evidence reference.",
  );
  return { reference: path, sha256: digest };
}
export const canonical = read("docs/requirements.json").requirements;
export const functionalRequirement = (value) =>
  one(
    value,
    canonical.map((r) => r.id),
  );

export function inventory(rows) {
  return unique(
    rows.map((c) => ({
      id: id(c.id),
      requirements: unique(c.requirements.map(functionalRequirement), (r) => r),
      level: one(c.type, [
        "API",
        "UI/E2E",
        "Integration",
        "Unit",
        "Concurrency",
        "Mobile",
        "Accessibility",
        "Regression",
      ]),
    })),
    (c) => c.id,
  );
}
export function instance(row, project = row.project) {
  const status = one(row.status, states);
  const attempts = row.attempts.map((a, i) => {
    assert.equal(a.retry, i, "Inconsistent retry sequence.");
    return {
      retry: i,
      status: one(
        a.status,
        states.filter((s) => s !== "notExecuted" && s !== "flaky"),
      ),
      durationMs: num(a.durationMs),
    };
  });
  if (status === "flaky")
    assert.ok(
      attempts.length >= 2 &&
        attempts.at(-1).status === "passed" &&
        attempts.some((a) => a.status !== "passed"),
    );
  else if (attempts.length) assert.equal(attempts.at(-1).status, status);
  else one(status, ["skipped", "notExecuted"]);
  const out = {
    id: id(row.id),
    project: label(project),
    repeat: integer(row.repeatIndex ?? 0),
    status,
    attempts,
    engine: row.engine
      ? token(row.engine, /^(chromium|firefox|webkit) \d+(?:\.\d+){0,4}$/)
      : null,
    cleaned: row.cleaned == null ? null : row.cleaned === true,
  };
  return out;
}
export function totals(rows) {
  unique(rows, (r) => [r.id, r.project, r.repeat].join("/"));
  return {
    declaredInstances: rows.length,
    uniqueExecuted: new Set(
      rows.filter((r) => r.attempts.length).map((r) => r.id),
    ).size,
    executedInstances: rows.filter((r) => r.attempts.length).length,
    attempts: rows.flatMap((r) => r.attempts).length,
    retries: rows.flatMap((r) => r.attempts).filter((a) => a.retry > 0).length,
    outcomes: Object.fromEntries(
      states.map((key) => [key, rows.filter((r) => r.status === key).length]),
    ),
  };
}
export const verified = "fully verified within documented scope";
export function coverage(cases, rows, complete) {
  const results = canonical.map(({ id, statement, risk }) => {
    const mapped = cases
      .filter((c) => c.level !== "Accessibility" && c.requirements.includes(id))
      .map((c) => c.id);
    const matching = rows.filter((row) => mapped.includes(row.id));
    const passing = mapped.filter((id) =>
      matching.some((r) => r.id === id && r.status === "passed"),
    );
    const failing = mapped.filter((id) =>
      matching.some(
        (r) => r.id === id && ["failed", "timedOut"].includes(r.status),
      ),
    );
    const status = failing.length
      ? "failed"
      : !passing.length
        ? "unverified"
        : complete &&
            mapped.every(
              (id) =>
                matching.some((r) => r.id === id) &&
                matching
                  .filter((r) => r.id === id)
                  .every((r) => r.status === "passed"),
            )
          ? verified
          : "partial";
    return { id, statement, risk, mapped, passing, failing, status };
  });
  return {
    counts: {
      total: results.length,
      mapped: results.filter((r) => r.mapped.length).length,
      passing: results.filter((r) => r.passing.length).length,
      verified: results.filter((r) => r.status === verified).length,
      critical: results.filter((r) => r.risk === "critical").length,
      criticalVerified: results.filter(
        (r) => r.risk === "critical" && r.status === verified,
      ).length,
    },
    results,
  };
}
export function audit(cases) {
  return cases
    .filter((c) => c.project === "accessibility")
    .flatMap((c) =>
      (c.observations ?? []).map((o) => ({
        id: id(c.id),
        page: label(o.page),
        axe: version(o.axe),
        status: one(c.status, states),
        passedRules: integer(o.passedRules),
        standards: o.tags.map(label),
        incomplete: o.incomplete.map(label),
        violations: o.violations.map((v) => ({
          rule: label(v.rule),
          impact: one(v.impact, [
            null,
            "minor",
            "moderate",
            "serious",
            "critical",
          ]),
          nodes: integer(v.nodes.length),
        })),
      })),
    );
}
export function browsers(rows) {
  return rows
    .filter(
      (r) => r.project.startsWith("smoke-") || r.project.startsWith("mobile-"),
    )
    .map((r) => ({
      id: r.id,
      project: r.project,
      repeat: r.repeat,
      engine: r.engine,
      status: r.status,
      viewport: r.project.startsWith("mobile-")
        ? { width: integer(Number(r.project.slice(7))), height: 844 }
        : null,
    }));
}
export function context(value) {
  const env = one(value.environment, ["local", "github-actions"]);
  const commit =
    value.commit === null ? null : token(value.commit, /^[a-f0-9]{40}$/);
  return {
    environment: env,
    platform: label(value.platform),
    arch: label(value.arch),
    node: version(value.node),
    commit,
    actions:
      env === "local"
        ? null
        : {
            runId: token(value.actions.runId, /^[1-9]\d*$/),
            attempt: token(value.actions.attempt, /^[1-9]\d*$/),
            job: label(value.actions.job),
            event: one(value.actions.event, [
              "push",
              "pull_request",
              "workflow_dispatch",
            ]),
          },
  };
}
export function latest(records) {
  const groups = {};
  for (const row of [...records].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt),
  )) {
    const key = row.kind + "-" + row.context.environment;
    groups[key] ??= {
      latest: null,
      latestCompleted: null,
      latestSuccessful: null,
    };
    const group = groups[key];
    group.latest ??= row.id;
    if (row.finishedAt && row.status !== "incomplete")
      group.latestCompleted ??= row.id;
    if (row.status === "passed") group.latestSuccessful ??= row.id;
  }
  return groups;
}
export function sanitize(text) {
  assert.ok(
    !/(?:\b(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]+|AKIA[A-Z0-9]{16})\b|\bBearer\s+[a-z0-9._-]{10,}|(?:cf_session|set-cookie|authorization|password)\s*[=:]\s*[^\s]|"(?:password|token|cookie|cookies|authorization|headers|storageState|sessions|secret|env)"\s*:|[A-Z]:[\\/]|\/(?:Users|home|tmp|private|runner|var|etc)\/|-----BEGIN [A-Z ]*PRIVATE KEY-----)/i.test(
      text,
    ),
    "Sensitive evidence rejected.",
  );
}
