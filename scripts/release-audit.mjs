import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { validatePackage } from "./evidence/cli.mjs";
import { validate as validatePerformance } from "../performance/evidence.mjs";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const digest = (p) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const evidenceDir = "docs/evidence/phase-5";
const portal = "apps/evidence-portal/dist";
const pack = validatePackage(evidenceDir);
const run = pack.runs.find(
  (r) => r.id === pack.latest["regression-local"].latestSuccessful,
);
assert.ok(run && run.kind === "regression");
const archived = read("docs/evidence/phase-3/executions.json");
const reviewedRequirements = read("docs/evidence/phase-3/requirements.json");
assert.equal(run.id, archived.gate.run);
const executed = archived.instances.filter((item) => item.attempts.length);
const outcomes = Object.fromEntries(
  Object.keys(run.totals.outcomes).map((key) => [
    key,
    archived.instances.filter((item) => item.status === key).length,
  ]),
);
const distinctCases = new Set(executed.map((item) => item.id)).size;
assert.equal(distinctCases, archived.logicalCases);
assert.equal(distinctCases, run.totals.uniqueExecuted);
assert.equal(executed.length, run.totals.executedInstances);
assert.deepEqual(outcomes, run.totals.outcomes);
assert.equal(
  run.requirements.counts.verified,
  reviewedRequirements.metrics.fullyVerified,
);
assert.equal(
  run.requirements.counts.criticalVerified,
  reviewedRequirements.metrics.criticalFullyVerified,
);
const passedBrowsers = run.browsers.filter(
  (r) => r.status === "passed" && r.project.startsWith("smoke-"),
);
const browserEngines = Object.fromEntries(
  [...new Set(passedBrowsers.map((r) => r.engine))].map((name) => [
    name,
    passedBrowsers.filter((r) => r.engine === name).length,
  ]),
);
const archivedPerformance = validatePerformance(
  read("docs/evidence/phase-4/runs.json"),
);
const ordinary = archivedPerformance.runs.filter(
  ({ run }) => run.scenario !== "threshold-probe",
);
const workloads = [
  ...new Set(
    ordinary
      .filter(({ run }) => run.status === "passed")
      .map(({ run }) => run.scenario),
  ),
];
const displayed = pack.runs.filter(
  (r) => r.kind === "performance" && r.status === "passed",
);
assert.deepEqual(
  [...new Set(displayed.map((r) => r.scenario))].sort(),
  [...workloads].sort(),
);
for (const { run: local, metrics } of ordinary) {
  const item = displayed.find((r) => r.id === local.id);
  assert.ok(item);
  for (const key of [
    "requests",
    "requestsPerSecond",
    "latencyMs",
    "endpointLatencyMs",
    "durationMs",
    "businessCheckRate",
    "unexpectedErrorRate",
  ])
    assert.deepEqual(metrics[key], item.metrics[key]);
}
const verifiedSeeded = pack.runs
  .filter((r) => r.kind === "seeded")
  .flatMap((r) => r.detections)
  .filter(
    (d) =>
      d.variants.some(
        (v) =>
          v.mode === "faulty" && v.status === "defect detected as expected",
      ) &&
      d.variants.some(
        (v) =>
          v.mode === "corrected" && v.status === "corrected variant passed",
      ),
  );
const archivedSeeded = read(
  "docs/evidence/phase-3/defects.json",
).defects.filter((d) => d.status === "detected and corrected variant verified");
assert.deepEqual(
  verifiedSeeded.map((d) => d.id).sort(),
  archivedSeeded.map((d) => d.id).sort(),
);
assert.ok(
  verifiedSeeded.every((d) => !archived.instances.some((t) => t.id === d.id)),
);
assert.equal(
  digest(portal + "/evidence/data.json"),
  digest(evidenceDir + "/data.json"),
);
assert.equal(
  digest(portal + "/evidence/manifest.json"),
  digest(evidenceDir + "/manifest.json"),
);
const projectFiles = [
  "README.md",
  "docs/advanced-quality.md",
  "docs/architecture.md",
  "docs/automation.md",
  "docs/business-rules.md",
  "docs/ci-evidence.md",
  "docs/performance.md",
  "docs/walkthrough.md",
  "defects/README.md",
];
let portableLinks = 0,
  localArtifactLinks = 0;
const unavailableArtifacts = [];
for (const doc of projectFiles) {
  for (const found of readFileSync(doc, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
    const href = found[1].split("#")[0];
    if (!href || /^(https?:|mailto:)/.test(href)) continue;
    const target = relative(".", resolve(dirname(doc), href)).replaceAll(
      "\\",
      "/",
    );
    assert.ok(
      !target.startsWith("../"),
      "Out-of-workspace documentation link: " + doc,
    );
    if (target.startsWith("artifacts/") || target.startsWith(".local/")) {
      localArtifactLinks++;
      if (!existsSync(target))
        unavailableArtifacts.push({ doc, reference: target });
    } else {
      assert.ok(
        existsSync(target),
        "Broken portable documentation link: " + doc + " → " + target,
      );
      portableLinks++;
    }
  }
}
const credentials =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16}|\b(?:cf_session|sessionToken)\s*=\s*[A-Za-z0-9_-]{32,}|\bBearer\s+[A-Za-z0-9._-]{24,}/;
const workstationPath =
  /[A-Za-z]:[\\/](?:Projects|Users|Documents)[\\/]|\/(?:Users|home)\/[a-z0-9_-]+\/(?!runner\/project)/i;
const builtFiles = readdirSync(portal, { recursive: true }).filter((p) =>
  /\.[a-z0-9]+$/i.test(p),
);
for (const file of builtFiles) {
  assert.ok(
    !/(?:^|[\\/])(?:\.env|\.auth|storageState|auth-state)|\.(?:sqlite.*|db|log|zip|webm|map)$/i.test(
      file,
    ),
    "Private build output: " + file,
  );
  if (!/\.png$/i.test(file)) {
    const text = readFileSync(join(portal, file), "utf8");
    assert.ok(
      !credentials.test(text) && !workstationPath.test(text),
      "Sensitive build text: " + file,
    );
  }
}
const licenseCounts = {};
const lock = read("package-lock.json");
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path.includes("node_modules/") || entry.link) continue;
  assert.ok(entry.license, "Missing lockfile license: " + path);
  licenseCounts[entry.license] = (licenseCounts[entry.license] ?? 0) + 1;
}
const notices = readFileSync(
  portal + "/reference/third-party-notices.txt",
  "utf8",
);
for (const name of [
  "react",
  "react-dom",
  "scheduler",
  "lucide-react",
  "zod",
  "vite",
]) {
  assert.ok(
    notices.includes(
      name + " " + lock.packages["node_modules/" + name].version,
    ),
  );
}
const root = read("package.json");
for (const command of [
  "dev",
  "test:install",
  "test:e2e",
  "test:api",
  "test:vitest",
  "test:concurrency",
  "test:defects",
  "test:performance:smoke",
  "test:performance:threshold",
  "evidence:generate",
  "evidence:validate",
  "portal:dev",
  "portal:build",
  "portal:preview",
  "verify:phase6",
])
  assert.ok(
    root.scripts[command],
    "Missing reproducibility script: " + command,
  );
const summary = {
  schemaVersion: 1,
  executedAt: new Date().toISOString(),
  baseline: run.id,
  distinctCases,
  ordinaryInstances: executed.length,
  outcomes,
  browserEngines,
  requirements: run.requirements.counts,
  workloadTypes: workloads,
  passingPerformanceRuns: displayed.length,
  seededDetections: verifiedSeeded.map((d) => d.id),
  diagnosticThresholdProbe: archivedPerformance.runs
    .filter((r) => r.run.scenario === "threshold-probe")
    .map((r) => ({ status: r.run.status, exitCode: r.run.exitCode })),
  reviewedLocalRecords: pack.runs.filter(
    (r) => r.context.environment === "local",
  ).length,
  hostedRecords: pack.runs.filter(
    (r) => r.context.environment === "github-actions",
  ).length,
  checkedOutputFiles: builtFiles.length,
  portableLinks,
  localArtifactLinks,
  unavailableArtifacts,
  licenseCounts,
  phase5EvidenceSha256: digest(evidenceDir + "/data.json"),
};
mkdirSync("artifacts/phase-7", { recursive: true });
writeFileSync(
  "artifacts/phase-7/release-audit.json",
  JSON.stringify(summary, null, 2) + "\n",
);
console.log(JSON.stringify(summary, null, 2));
