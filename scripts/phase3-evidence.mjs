import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
export function assemble(run) {
  if (!/^[A-Za-z0-9-]+-gate-[a-f0-9]{8}$/.test(run))
    throw Error("Expected a gate run ID.");
  const dir = "artifacts/phase-3/" + run;
  const gate = read(dir + "/gate.json");
  const out = join(dir, "evidence");
  mkdirSync(out, { recursive: true });
  function save(name, data) {
    writeFileSync(
      join(out, name + ".json"),
      JSON.stringify(data, null, 2) + "\n",
    );
  }
  const inventory = read(join(dir, "inventory.json"));
  const declarations = new Map(inventory.map((c) => [c.id, c]));
  const sources = [],
    instances = [];
  function source(path, meta) {
    sources.push({ path, sha256: sha(path), ...meta });
    return path;
  }
  for (const [phase, suffix] of [
    [2, "all"],
    [3, "advanced"],
  ]) {
    const path =
      "artifacts/phase-" + phase + "/" + run + "-" + suffix + "/summary.json";
    const { cases, ...meta } = read(path);
    source(path, meta);
    for (const c of cases) instances.push({ ...c, source: path });
  }
  const unit = "artifacts/phase-2/" + run + "-vitest";
  const vr = read(unit + "/results.json");
  const vs = source(unit + "/results.json", {
    ...read(unit + "/run.json"),
    version: read("node_modules/vitest/package.json").version,
  });
  for (const file of vr.testResults)
    for (const c of file.assertionResults) {
      instances.push({
        id: c.title.split(" ")[0],
        project: "vitest",
        status: c.status,
        engine: null,
        attempts: [{ status: c.status, retry: 0, durationMs: c.duration }],
        source: vs,
      });
    }
  for (const c of instances)
    if (!declarations.has(c.id)) throw Error("Unregistered execution " + c.id);
  const batch = read("artifacts/phase-3/" + run + "-defects/detections.json");
  const before = read("docs/evidence/phase-3/investigations.json");
  const catalog = read("defects/catalog.json");
  const defects = catalog.map((d) => {
    const pair = batch.results.find((r) => r.id === d.id);
    const failure = pair
      ? pair.runs[0]
      : before.accessibility.cases
          .filter((c) =>
            c.observations.some((o) =>
              o.violations.some((v) => v.rule === d.signature),
            ),
          )
          .map((c) => ({
            id: c.id,
            run: before.accessibility.run,
            rule: d.signature,
          }));
    const passing = pair
      ? pair.runs[1]
      : instances
          .filter((c) => d.tests.includes(c.id))
          .map((c) => ({ id: c.id, source: c.source, status: c.status }));
    const corrected = pair
      ? pair.runs[0].status === "defect detected as expected" &&
        pair.runs[1].status === "corrected variant passed"
      : failure.length > 0 &&
        passing.length > 0 &&
        passing.every((x) => x.status === "passed");
    return {
      ...d,
      failureEvidence: failure,
      regressionEvidence: passing,
      status: corrected
        ? pair
          ? "detected and corrected variant verified"
          : "fixed and verified"
        : "open or unverified",
    };
  });
  const scopeGates = {
    "ORD-004": [
      "E2E-RECOVERY-001",
      "E2E-RECOVERY-002",
      "API-BOUND-001",
      "CONC-IDEMP-001",
    ],
    "ORD-005": ["CONC-ORD-001", "CONC-ORD-002", "CONC-ORD-003"],
    "DATA-002": ["CONC-INV-001", "CONC-INV-002", "CONC-ORD-003"],
  };
  const historical = read("docs/evidence/phase-2/requirements.json");
  const requirements = read("docs/requirements.json").requirements.map((r) => {
    const mapped = inventory.filter(
      (c) => c.requirements.includes(r.id) && c.type !== "Accessibility",
    );
    const relatedAudits = inventory
      .filter(
        (c) => c.type === "Accessibility" && c.requirements.includes(r.id),
      )
      .map((c) => c.id);
    const automated = mapped.map((c) => c.id);
    const rows = instances.filter((c) => automated.includes(c.id));
    const idsFor = (status) => [
      ...new Set(rows.filter((c) => c.status === status).map((c) => c.id)),
    ];
    const passing = idsFor("passed"),
      failing = idsFor("failed");
    const missing = automated.filter((id) => !passing.includes(id));
    const scope = scopeGates[r.id] ?? [];
    const allPass =
      rows.every((c) => c.status === "passed") &&
      !missing.length &&
      scope.every((id) => passing.includes(id));
    const status = !mapped.length
      ? "not covered"
      : !rows.length
        ? "not executed"
        : failing.length
          ? "failed"
          : allPass
            ? "fully verified within documented scope"
            : "partially verified";
    return {
      ...r,
      automated,
      relatedAudits,
      levels: [...new Set(mapped.map((c) => c.type))],
      manualWalkthroughSteps: historical.find((h) => h.id === r.id)
        .manualWalkthroughSteps,
      passing,
      failing,
      missing,
      scopeGates: scope,
      status,
      defectIds: defects
        .filter((d) => d.requirements.includes(r.id))
        .map((d) => d.id),
      evidenceSources: [...new Set(rows.map((c) => c.source))],
    };
  });
  const count = (pred) => requirements.filter(pred).length;
  const full = (r) => r.status === "fully verified within documented scope";
  const metrics = {
    total: requirements.length,
    mapped: count((r) => r.automated.length > 0),
    withPassing: count((r) => r.passing.length > 0),
    fullyVerified: count(full),
    partial: count((r) => r.status === "partially verified"),
    critical: count((r) => r.risk === "critical"),
    criticalPassing: count(
      (r) => r.risk === "critical" && r.passing.length > 0,
    ),
    criticalFullyVerified: count((r) => r.risk === "critical" && full(r)),
  };
  const execution = {
    schemaVersion: 1,
    gate,
    clock: "2026-01-15",
    lockfileSha256: sha("package-lock.json"),
    playwright: read("node_modules/@playwright/test/package.json").version,
    axe: read("node_modules/axe-core/package.json").version,
    sources,
    logicalCases: inventory.length,
    instances,
    distinctExecuted: new Set(
      instances.filter((c) => c.attempts.length).map((c) => c.id),
    ).size,
  };
  save("executions", execution);
  save("inventory", inventory);
  save("requirements", { schemaVersion: 1, run, metrics, requirements });
  save("defects", { schemaVersion: 1, run, batch: batch.batch, defects });
  save("observations", {
    schemaVersion: 1,
    run,
    observations: instances
      .filter((c) => c.observations?.length || c.project.startsWith("smoke-"))
      .map((c) => ({
        id: c.id,
        requirements: declarations.get(c.id).requirements,
        engine: c.engine,
        project: c.project,
        repeat: c.repeatIndex,
        status: c.status,
        measurements: c.observations,
        source: c.source,
      })),
  });
  for (const s of sources)
    if (!existsSync(s.path)) throw Error("Missing source report.");
  return out;
}
