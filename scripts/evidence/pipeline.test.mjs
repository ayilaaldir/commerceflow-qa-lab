import assert from "node:assert/strict";
import { test } from "node:test";
import { executeGate, read } from "../ci/gate.mjs";
import { activeRegression, gateRecord, history, seeded } from "./inputs.mjs";
import { latest, sanitize, source } from "./model.mjs";
import { validateData } from "./cli.mjs";

function fixture() {
  const input = history();
  return {
    schemaVersion: 1,
    project: {
      name: "CommerceFlow QA Lab",
      system: "Synthetic commerce storefront and API",
      requirements: 20,
      criticalRequirements: 10,
    },
    runs: input.runs,
    genuineDefects: input.genuine,
    accessibilityHistory: input.accessibilityHistory,
    latest: latest(input.runs),
  };
}
test("reviewed sources preserve distinct cases, execution instances, thresholds and provenance", () => {
  const data = validateData(fixture());
  const rows = data.runs.filter((r) => r.kind === "regression");
  assert.deepEqual(
    rows.map((r) => [r.totals.uniqueExecuted, r.totals.executedInstances]),
    [
      [90, 90],
      [112, 135],
    ],
  );
  assert.deepEqual(
    rows.map((r) => r.requirements.counts.criticalVerified),
    [7, 10],
  );
  assert.ok(
    data.runs.every(
      (r) => r.context.environment === "local" && r.context.actions === null,
    ),
  );
  assert.equal(
    data.runs.filter((r) => r.kind === "threshold-probe")[0].exitCode,
    99,
  );
  assert.equal(data.runs.find((r) => r.kind === "seeded").detections.length, 3);
});
test("rejects an inconsistent total, invalid value, missing provenance and mixed cases", () => {
  const changes = [
    (x) => x.runs[1].totals.executedInstances++,
    (x) => (x.runs[1].instances[0].attempts[0].durationMs = -1),
    (x) => {
      delete x.runs[1].context.node;
    },
    (x) => (x.runs[1].instances[0].id = "SEED-001"),
    (x) => x.runs[1].inventory.push(x.runs[1].inventory[0]),
    (x) => x.runs[1].inventory[0].requirements.push("BAD-001"),
    (x) => x.runs[1].requirements.counts.criticalVerified++,
    (x) => {
      x.schemaVersion = 4;
    },
  ];
  for (const mutate of changes) {
    const input = fixture();
    mutate(input);
    assert.throws(() => validateData(input));
  }
});
test("required execution reports cannot be absent on a passing gate", () => {
  const gate = {
    run: "fictional-missing-source",
    status: "passed",
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:01:00.000Z",
    provenance: fixture().runs[0].context,
  };
  assert.throws(() => activeRegression(gate, []));
  const partial = activeRegression(
    { ...gate, status: "incomplete", finishedAt: null },
    [],
  );
  assert.equal(partial.totals.executedInstances, 0);
  assert.equal(partial.requirements.counts.verified, 0);
  assert.throws(() => gateRecord({ schemaVersion: 999 }));
});
test("sanitization rejects credentials, storage state and private Windows and Linux paths", () => {
  for (const sample of [
    '{"authorization":"hidden"}',
    '{"storageState":[]}',
    '{"Cookie":"redacted?"}',
    "cf_session=fake-sensitive-value",
    "github_pat_fake_example_only",
    "Bearer example-token123",
    "secret at C:\\Users\\sample",
    "/home/runner/project",
  ])
    assert.throws(() => sanitize(sample));
  assert.doesNotThrow(() => sanitize(JSON.stringify(fixture())));
  assert.throws(() => source("docs/evidence/phase-3/does-not-exist.json"));
  assert.throws(() => source("artifacts/phase-3/../private.json"));
});
test("unsafe seeded or environment failures cannot count as deliberate detection", () => {
  const historical = read("docs/evidence/phase-3/defects.json").defects.find(
    (d) => d.id === "SEED-001",
  );
  const row = {
    id: historical.id,
    test: historical.tests[0],
    classification: historical.classification,
    runs: [
      structuredClone(historical.failureEvidence),
      structuredClone(historical.regressionEvidence),
    ],
  };
  assert.equal(seeded([row]).length, 1);
  row.runs[0].exit = null;
  assert.throws(() => seeded([row]));
  row.classification = "genuine";
  assert.throws(() => seeded([row]));
});
test("latest failed and incomplete runs remain visible beside the prior success", () => {
  const run = (id, status, day, finishedAt = true) => ({
    id,
    kind: "regression",
    status,
    startedAt: "2026-01-0" + day + "T00:00:00.000Z",
    finishedAt,
    context: { environment: "local" },
  });
  const result = latest([
    run("success", "passed", 1),
    run("failure", "failed", 2),
    run("interrupted", "incomplete", 3, false),
  ]);
  assert.deepEqual(result["regression-local"], {
    latest: "interrupted",
    latestCompleted: "failure",
    latestSuccessful: "success",
  });
});
test("the gate records and propagates the first nonzero exit code", () => {
  const visited = [];
  const exit = executeGate(
    ["first", "threshold", "unreached"],
    (name) => ({ exit: name === "threshold" ? 99 : 0 }),
    (name, result) => visited.push([name, result.exit]),
  );
  assert.equal(exit, 99);
  assert.deepEqual(visited, [
    ["first", 0],
    ["threshold", 99],
  ]);
});
