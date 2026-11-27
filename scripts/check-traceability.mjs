import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
export function check(dir) {
  const read = (name) =>
    JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
  const inv = read("inventory"),
    ex = read("executions"),
    req = read("requirements"),
    defects = read("defects").defects;
  const ids = new Set(inv.map((c) => c.id)),
    sources = new Set(ex.sources.map((s) => s.path));
  const canonical = JSON.parse(
    readFileSync("docs/requirements.json", "utf8"),
  ).requirements;
  assert.equal(ids.size, inv.length);
  assert.equal(req.run, ex.gate.run);
  assert.equal(req.requirements.length, canonical.length);
  for (const c of inv) {
    assert.ok(existsSync(c.reference.replace(/:\d+$/, "")), c.reference);
    assert.ok(
      c.requirements.every((ref) => canonical.some((r) => r.id === ref)),
    );
  }
  for (const x of ex.instances) {
    assert.ok(ids.has(x.id));
    assert.ok(sources.has(x.source));
  }
  for (const r of req.requirements) {
    const original = canonical.find((c) => c.id === r.id);
    assert.equal(r.statement, original.statement);
    assert.equal(r.risk, original.risk);
    for (const id of r.automated)
      assert.ok(
        inv.some(
          (c) =>
            c.id === id &&
            c.requirements.includes(r.id) &&
            c.type !== "Accessibility",
        ),
      );
    for (const id of r.passing)
      assert.ok(ex.instances.some((c) => c.id === id && c.status === "passed"));
    for (const id of r.defectIds) assert.ok(defects.some((d) => d.id === id));
    if (r.status.startsWith("fully")) {
      assert.ok(r.automated.length > 0);
      assert.ok(r.automated.every((id) => r.passing.includes(id)));
      assert.equal(r.failing.length, 0);
    }
  }
  for (const d of defects) {
    assert.ok(d.tests.every((id) => ids.has(id)));
    assert.ok(d.failureEvidence);
    assert.ok(d.regressionEvidence);
  }
  console.log(
    ids.size +
      " case declarations, " +
      ex.instances.length +
      " selected instances, " +
      req.requirements.length +
      " requirement records and " +
      defects.length +
      " defect records validated.",
  );
}
if (process.argv[1]?.endsWith("check-traceability.mjs"))
  check(process.argv[2] ?? "docs/evidence/phase-3");
