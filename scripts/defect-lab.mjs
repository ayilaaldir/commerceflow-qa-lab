import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
if (process.env.CF_GATE_RUN && !/^[a-zA-Z0-9-]+$/.test(process.env.CF_GATE_RUN))
  throw Error("Invalid gate identifier.");
const cases = [
  {
    id: "SEED-001",
    variant: "cap",
    test: "REG-DISC-001",
    metric: "discount-cap",
    expected: 50000,
    faulty: 85000,
  },
  {
    id: "SEED-002",
    variant: "replay",
    test: "REG-IDEMP-001",
    metric: "approved-replay-status",
    expected: 200,
    faulty: 402,
  },
  {
    id: "SEED-003",
    variant: "stock",
    test: "REG-STOCK-001",
    metric: "stock-deduction",
    expected: 2,
    faulty: 1,
  },
];
const filter = process.argv[2];
if (filter && !cases.some((c) => c.id === filter))
  throw Error("Choose SEED-001, SEED-002 or SEED-003.");
const stamp = new Date().toISOString(),
  batch = process.env.CF_GATE_RUN
    ? process.env.CF_GATE_RUN + "-defects"
    : stamp.replace(/[:.]/g, "-") + "-defects-" + randomUUID().slice(0, 8);
const base = "artifacts/phase-3",
  output = join(base, batch),
  results = [];
mkdirSync(output, { recursive: true });
for (const entry of cases.filter((c) => !filter || c.id === filter)) {
  const pair = [];
  for (const mode of ["faulty", "corrected"]) {
    const run = batch + "-" + entry.variant + "-" + mode;
    const temp = resolve(".local/pw-temp");
    const env = {
      ...process.env,
      CF_PHASE: "3",
      CF_SUITE: mode === "faulty" ? "seeded" : "corrected",
      CF_LAB_VARIANT: mode === "faulty" ? entry.variant : "",
      CF_RUN_ID: run,
      TEMP: temp,
      TMP: temp,
      TMPDIR: temp,
    };
    const res = spawnSync(
      process.execPath,
      [
        "node_modules/playwright/cli.js",
        "test",
        "--project=corrected",
        "--grep",
        entry.test,
      ],
      { env, stdio: "inherit" },
    );
    const outcome = {
      run,
      mode,
      status: "environment failure",
      exit: res.status,
    };
    try {
      const summary = JSON.parse(
        readFileSync(join(base, run, "summary.json"), "utf8"),
      );
      const [c] = summary.cases;
      if (
        summary.cases.length !== 1 ||
        c.id !== entry.test ||
        !c.cleaned ||
        c.attempts.length !== 1
      )
        throw Error("Incomplete test or teardown.");
      const [obs] = c.observations;
      if (obs?.metric !== entry.metric || obs.expected !== entry.expected)
        throw Error("Missing intended observation.");
      outcome.observation = obs;
      if (mode === "faulty") {
        const report = JSON.parse(
          readFileSync(join(base, run, "results.json"), "utf8"),
        );
        const errors = [];
        function visit(s) {
          for (const spec of s.specs ?? [])
            for (const t of spec.tests)
              for (const r of t.results) errors.push(...r.errors);
          (s.suites ?? []).forEach(visit);
        }
        report.suites.forEach(visit);
        const intended = "Settlement invariant " + entry.metric;
        const matched =
          errors.length === 1 &&
          errors[0].message?.includes(intended) &&
          obs.actual === entry.faulty;
        outcome.status =
          res.status === 1 && c.status === "failed" && matched
            ? "defect detected as expected"
            : c.status === "passed"
              ? "defect not detected"
              : "incorrect failure reason";
        if (matched)
          outcome.assertion = stripVTControlCharacters(errors[0].message)
            .split("\n")
            .filter(
              (l) =>
                l.includes(intended) ||
                l.includes("Expected:") ||
                l.includes("Received:"),
            )
            .join("\n");
      } else
        outcome.status =
          c.status === "passed" &&
          res.status === 0 &&
          obs.actual === obs.expected
            ? "corrected variant passed"
            : "corrected variant failed";
    } catch (error) {
      console.error(error.message);
    }
    pair.push(outcome);
  }
  results.push({
    ...entry,
    classification: "intentionally seeded",
    runs: pair,
  });
}
writeFileSync(
  join(output, "detections.json"),
  JSON.stringify(
    { schemaVersion: 1, batch, startedAt: stamp, results },
    null,
    2,
  ) + "\n",
);
console.log("Defect laboratory evidence: " + output);
if (
  results.some(
    (r) =>
      r.runs[0].status !== "defect detected as expected" ||
      r.runs[1].status !== "corrected variant passed",
  )
)
  process.exitCode = 1;
