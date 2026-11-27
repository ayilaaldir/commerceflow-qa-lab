import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
const require = createRequire(import.meta.url);
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const [pwDir, vitestDir] = process.argv.slice(2);
if (!pwDir || !vitestDir)
  throw Error(
    "Pass a Playwright all-suite directory and a Vitest report directory.",
  );
const pw = load(join(pwDir, "summary.json")),
  raw = load(join(pwDir, "results.json")),
  v = load(join(vitestDir, "results.json")),
  vRun = load(join(vitestDir, "run.json"));
if (pw.suite !== "all")
  throw Error("A combined run is required for the phase snapshot.");
const inventory = load("artifacts/metadata/inventory.json").filter((c) =>
    /^(tests\/(api|e2e)\/|apps\/api\/test\/)/.test(c.reference),
  ),
  requirements = load("docs/requirements.json").requirements;
const review = load("tests/metadata/review.json");
const results = [];
for (const test of pw.cases)
  results.push({
    id: test.id,
    status: test.status,
    attempts: test.attempts,
    cleaned: test.cleaned,
  });
for (const file of v.testResults)
  for (const item of file.assertionResults) {
    const id = item.title.split(" ")[0],
      status =
        { pending: "skipped", todo: "notExecuted" }[item.status] ?? item.status;
    results.push({
      id,
      status,
      attempts: ["skipped", "notExecuted"].includes(status)
        ? []
        : [{ retry: 0, status, durationMs: item.duration }],
    });
  }
if (results.some((r) => !inventory.some((c) => c.id === r.id)))
  throw Error("Unknown case in results. Refresh the inventory.");
const mapping = requirements.map((req) => {
  const ids = inventory
    .filter((c) => c.requirements.includes(req.id))
    .map((c) => c.id);
  const matched = results.filter((r) => ids.includes(r.id)),
    passed = [
      ...new Set(matched.filter((r) => r.status === "passed").map((r) => r.id)),
    ];
  const failed = matched
    .filter((r) => ["failed", "timedOut"].includes(r.status))
    .map((r) => r.id);
  const allPassed =
    ids.length > 0 &&
    ids.every((id) => passed.includes(id)) &&
    matched.every((r) => r.status === "passed");
  return {
    ...req,
    automated: ids,
    manualWalkthroughSteps: review.manualSteps[req.id] ?? [],
    passing: passed,
    failing: failed,
    unavailable: ids.filter(
      (id) => !matched.some((r) => r.id === id && r.attempts.length),
    ),
    evidence: failed.length
      ? "failing"
      : allPassed
        ? "all mapped cases passed"
        : matched.length
          ? "incomplete"
          : "unavailable",
    disposition: !ids.length
      ? "uncovered"
      : allPassed && !review.remaining[req.id]
        ? "verified within mapped scenarios"
        : "partial",
    remaining: review.remaining[req.id] ?? null,
  };
});
const dir = join(pwDir, "review");
mkdirSync(dir, { recursive: true });
const write = (name, data) =>
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + "\n");
const browser =
  require("./../node_modules/playwright-core/browsers.json").browsers.find(
    (b) => b.name === "chromium",
  );
const coverage = load(join(vitestDir, "coverage", "coverage-summary.json"));
write("execution.json", {
  runs: {
    playwright: {
      directory: basename(pwDir),
      startedAt: pw.startedAt,
      durationMs: pw.durationMs,
      status: pw.status,
      stats: raw.stats,
      version: pw.playwright,
      workers: pw.workers,
      retries: pw.retries,
      browser: "Chromium " + browser.browserVersion,
      revision: browser.revision,
    },
    vitest: {
      directory: basename(vitestDir),
      ...vRun,
      version: require("vitest/package.json").version,
    },
  },
  environment: {
    node: pw.node,
    platform: pw.platform,
    arch: pw.arch,
    clock: "2026-01-15",
    lockfileSha256: createHash("sha256")
      .update(readFileSync("package-lock.json"))
      .digest("hex"),
  },
  results,
  backendCoverage: {
    files: ["apps/api/src/auth.ts", "apps/api/src/commerce.ts"],
    total: coverage.total,
  },
});
write("requirements.json", mapping);
write("inventory.json", inventory);
console.log(
  "Allowlisted execution data, inventory and requirement mapping in " + dir,
);
