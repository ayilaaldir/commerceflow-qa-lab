import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { relative, join } from "node:path";
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
const requirements = load("docs/requirements.json").requirements;
const vitest = load("tests/metadata/vitest.json");
const cases = [];
function discover(args, phase = "2") {
  const env = { ...process.env };
  env.CF_PHASE = phase;
  delete env.CF_SUITE;
  delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
  delete env.PLAYWRIGHT_JSON_OUTPUT_NAME;
  delete env.PLAYWRIGHT_JSON_OUTPUT_DIR;
  const r = spawnSync(process.execPath, args, {
    env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw Error("Discovery failed: " + r.stderr);
  return JSON.parse(r.stdout);
}
function add(id, description, refs, expected, reference, type, tags = []) {
  if (
    !/^(API|E2E|UNIT|INT|CONC|A11Y|MOB|REG)-[A-Z]+-\d{3}$/.test(id) ||
    cases.some((c) => c.id === id) ||
    !existsSync(reference.replace(/:\d+$/, "")) ||
    !expected ||
    !refs.length ||
    refs.some((k) => !requirements.some((r) => r.id === k))
  )
    throw Error("Invalid ID, requirement or expectation: " + id);
  const risks = requirements
    .filter((r) => refs.includes(r.id))
    .map((r) => r.risk);
  cases.push({
    id,
    description,
    expected,
    requirements: refs,
    reference,
    type,
    feature: id.split("-")[1],
    risk: ["critical", "high", "medium"].find((r) => risks.includes(r)),
    tags,
  });
}
const listing = [
  "node_modules/playwright/cli.js",
  "test",
  "--list",
  "--reporter=json",
];
function readSuite(suite, rootDir, phase) {
  for (const spec of suite.specs ?? []) {
    const [id, ...title] = spec.title.split(" ");
    const details = spec.tests[0].annotations;
    const reference =
      relative(process.cwd(), join(rootDir, spec.file)).replaceAll("\\", "/") +
      ":" +
      spec.line;
    const prior = cases.find((c) => c.id === id);
    // Multiple projects and repeatEach may discover the same declaration.
    if (
      prior &&
      prior.reference === reference &&
      prior.description === title.join(" ") &&
      phase === "3"
    )
      continue;
    add(
      id,
      title.join(" "),
      (details.find((a) => a.type === "requirements")?.description ?? "")
        .split(" ")
        .filter(Boolean),
      details.find((a) => a.type === "expected")?.description,
      reference,
      {
        CONC: "Concurrency",
        MOB: "Mobile",
        A11Y: "Accessibility",
        REG: "Regression",
        API: "API",
      }[id.split("-")[0]] ?? "UI/E2E",
      spec.tags,
    );
  }
  for (const child of suite.suites ?? []) readSuite(child, rootDir, phase);
}
for (const phase of ["2", "3"]) {
  const pw = discover(listing, phase);
  pw.suites.forEach((s) => readSuite(s, pw.config.rootDir, phase));
}
const discovered = discover([
  "node_modules/vitest/vitest.mjs",
  "list",
  "--json",
]);
for (const entry of discovered) {
  const [id, ...title] = entry.name.split(" > ").at(-1).split(" ");
  const matching = vitest.filter((v) => v.id === id);
  if (matching.length !== 1)
    throw Error("Missing or duplicate Vitest metadata: " + id);
  add(
    id,
    title.join(" "),
    matching[0].requirements,
    matching[0].expected,
    relative(process.cwd(), entry.file).replaceAll("\\", "/"),
    id.startsWith("INT") ? "Integration" : "Unit",
  );
}
if (vitest.length !== discovered.length)
  throw Error("Unused Vitest metadata entry.");
mkdirSync("artifacts/metadata", { recursive: true });
writeFileSync(
  "artifacts/metadata/inventory.json",
  JSON.stringify(
    cases.sort((a, b) => a.id.localeCompare(b.id)),
    null,
    2,
  ) + "\n",
);
console.log(
  cases.length +
    " unique cases validated against " +
    requirements.length +
    " requirements. Inventory: artifacts/metadata/inventory.json",
);
