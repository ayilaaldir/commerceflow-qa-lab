import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadEvidence, latestRegression } from "../src/evidence.ts";
const source = new URL(
  "../../../docs/evidence/phase-5/data.json",
  import.meta.url,
);
const data = readFileSync(source, "utf8");
const base = new URL("https://example.invalid/repository/evidence/");
function mock(payload = data, man = (p) => p) {
  const record = {
    schemaVersion: 1,
    generatedAt: "2026-11-27T07:34:06.705Z",
    files: [
      {
        path: "data.json",
        sha256: createHash("sha256").update(payload).digest("hex"),
      },
    ],
  };
  return async (url) => {
    if (String(url) === String(base) + "manifest.json")
      return Response.json(man(record));
    assert.equal(String(url), String(base) + "data.json");
    return new Response(payload);
  };
}
test("loads the reviewed manifest and evidence at a repository-relative path", async () => {
  const manifest = readFileSync(new URL("manifest.json", source), "utf8");
  const result = await loadEvidence(
    base,
    async (url) =>
      new Response(String(url).endsWith("manifest.json") ? manifest : data),
  );
  assert.equal(result.kind, "ready");
  const run = latestRegression(result.data, "local", "latestSuccessful");
  assert.equal(result.data.runs.filter((r) => r.context.environment === "local").length, 20);
  assert.equal(run.totals.uniqueExecuted, 112);
  assert.equal(run.totals.executedInstances, 135);
  assert.equal(run.requirements.counts.criticalVerified, 10);
  const hosted = latestRegression(result.data, "github-actions", "latestSuccessful");
  assert.equal(hosted.context.environment, "github-actions");
  assert.notEqual(hosted.id, run.id);
  assert.equal(hosted.totals.outcomes.passed, 135);
  assert.equal(result.data.runs.filter((r) => r.kind === "regression" && r.context.environment === "github-actions" && r.status === "failed").length, 2);
});
test("distinguishes missing manifest, missing payload and network error", async () => {
  for (const read of [
    async () => new Response(null, { status: 404 }),
    async (url) =>
      String(url).endsWith("manifest.json")
        ? mock()(url)
        : new Response(null, { status: 404 }),
    async () => {
      throw Error("fixture network error");
    },
  ])
    assert.equal((await loadEvidence(base, read)).kind, "unavailable");
});
test("rejects manifest mismatches, cross-origin paths, schemas, invalid JSON and inconsistent totals", async () => {
  const broken = JSON.parse(data);
  broken.runs.find((r) => r.kind === "regression").totals.executedInstances++;
  for (const read of [
    mock(data, (x) => ({ ...x, schemaVersion: 2 })),
    mock(data, (x) => ({
      ...x,
      files: [{ ...x.files[0], path: "https://example.invalid/secret.json" }],
    })),
    mock(data, (x) => ({
      ...x,
      files: [{ path: "data.json", sha256: "0".repeat(64) }],
    })),
    mock("{"),
    mock(JSON.stringify({ ...JSON.parse(data), schemaVersion: 2 })),
    mock(JSON.stringify(broken)),
  ])
    assert.equal((await loadEvidence(base, read)).kind, "invalid");
});
test("keeps latest interrupted, completed failed and successful hosted fixtures separate", async () => {
  const payload = JSON.parse(data);
  const prior = payload.runs.find(
    (r) => r.id === payload.latest["regression-local"].latestSuccessful,
  );
  const [passing, failing, interrupted] = [
    "passed",
    "failed",
    "interrupted",
  ].map((status, idx) => ({
    ...prior,
    id: "hosted-fixture-" + status,
    status,
    startedAt: "2026-11-28T07:0" + idx + ":00.000Z",
    finishedAt: idx === 2 ? null : "2026-11-28T07:0" + idx + ":05.000Z",
    context: {
      ...prior.context,
      environment: "github-actions",
      platform: "linux",
      commit: "a".repeat(40),
      actions: {
        runId: String(100 + idx),
        attempt: "1",
        job: "verify",
        event: "pull_request",
      },
    },
  }));
  payload.runs.push(passing, failing, interrupted);
  payload.latest["regression-github-actions"] = {
    latest: interrupted.id,
    latestCompleted: failing.id,
    latestSuccessful: passing.id,
  };
  const result = await loadEvidence(base, mock(JSON.stringify(payload)));
  assert.equal(result.kind, "ready");
  for (const [field, expected] of [
    ["latest", "interrupted"],
    ["latestCompleted", "failed"],
    ["latestSuccessful", "passed"],
  ]) {
    assert.equal(
      latestRegression(result.data, "github-actions", field).status,
      expected,
    );
  }
  const wrong = JSON.stringify({
    ...payload,
    latest: {
      "regression-local": {
        latest: passing.id,
        latestCompleted: null,
        latestSuccessful: null,
      },
    },
  });
  assert.equal((await loadEvidence(base, mock(wrong))).kind, "invalid");
});
