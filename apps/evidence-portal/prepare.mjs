import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
process.chdir(join(here, "../.."));
// Import after switching to the repository root. The Phase 5 validator reads the requirement inventory there.
const { validatePackage } = await import("../../scripts/evidence/cli.mjs");
const { sanitize } = await import("../../scripts/evidence/model.mjs");
const packageDir = "docs/evidence/phase-5";
validatePackage(packageDir);
const files = new Map();
function include(target, path) {
  files.set(target, readFileSync(path));
}
function json(target, value) {
  files.set(target, Buffer.from(JSON.stringify(value, null, 2) + "\n"));
}
include("evidence/manifest.json", packageDir + "/manifest.json");
include("evidence/data.json", packageDir + "/data.json");
include("reference/openapi.json", "docs/openapi.json");
include("reference/requirements.json", "docs/requirements.json");
include("reference/storefront.png", "docs/evidence/storefront.png");
const locked = JSON.parse(readFileSync("package-lock.json", "utf8")).packages;
const browserLicenses = [
  ["react", "LICENSE"],
  ["react-dom", "LICENSE"],
  ["scheduler", "LICENSE"],
  ["lucide-react", "LICENSE"],
  ["zod", "LICENSE"],
  ["vite", "LICENSE.md"],
];
const notices = browserLicenses.map(([name, file]) => {
  const path = "node_modules/" + name;
  const installed = JSON.parse(
    readFileSync(join(path, "package.json"), "utf8"),
  );
  assert.equal(installed.version, locked[path].version);
  const license = readFileSync(join(path, file), "utf8");
  const content =
    name === "vite"
      ? license.split("# Licenses of bundled dependencies")[0]
      : license;
  return name + " " + installed.version + "\n\n" + content.trim();
});
files.set(
  "reference/third-party-notices.txt",
  Buffer.from(notices.join("\n\n---\n\n") + "\n"),
);
for (const name of [
  "architecture",
  "business-rules",
  "performance",
  "automation",
  "ci-evidence",
]) {
  const path = "docs/" + name + ".md";
  // Publish the prose as a download. Preserve labels for repository-only links.
  const content = readFileSync(path, "utf8").replace(
    /\[([^\]]+)\]\((?!https:\/\/)[^)]+\)/g,
    "$1",
  );
  files.set("reference/" + name + ".md", Buffer.from(content));
}
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const tests = read("docs/evidence/phase-3/inventory.json").map(
  ({ id, description, expected, feature }) => ({
    id,
    description,
    expected,
    feature,
  }),
);
const defects = read("defects/catalog.json").map(
  ({
    id,
    title,
    classification,
    requirements,
    tests,
    severity,
    expected,
    actual,
    rootCause,
    correction,
  }) => ({
    id,
    title,
    classification,
    requirements,
    tests,
    severity,
    expected,
    actual,
    rootCause,
    correction,
  }),
);
json("reference/catalog.json", { tests, defects });
for (const [name, bytes] of files) {
  if (name.endsWith(".png")) continue;
  let check = bytes.toString("utf8");
  if (name === "reference/openapi.json") {
    const contract = JSON.parse(check);
    const password =
      contract.components.schemas.Credentials.properties.password;
    assert.deepEqual(password, {
      type: "string",
      minLength: 8,
      maxLength: 128,
    });
    delete contract.components.schemas.Credentials.properties.password;
    check = JSON.stringify(contract);
  }
  if (name.endsWith(".md") || name.endsWith(".txt"))
    check = check.replace(
      /https?:\/\/(?:127\.0\.0\.1|(?:docs\.)?github\.com|grafana\.com|playwright\.dev)(?=\/|:|[\s)])/g,
      "public-reference",
    );
  try {
    sanitize(check);
  } catch {
    throw Error("Public asset failed privacy review: " + name);
  }
}
const root = join(here, ".local", "public");
function directory(path) {
  mkdirSync(path, { recursive: true });
  assert.equal(realpathSync(path), path, "Unsafe staging directory.");
}
directory(root);
for (const folder of ["evidence", "reference"]) directory(join(root, folder));
for (const relative of readdirSync(root, { recursive: true })) {
  const path = relative.replaceAll("\\", "/");
  const physical = join(root, relative);
  const stat = lstatSync(physical);
  assert.ok(
    !stat.isSymbolicLink() &&
      (stat.isDirectory()
        ? ["reference", "evidence"].includes(path)
        : files.has(path) && stat.isFile() && stat.nlink === 1),
    "Unexpected file in the portal staging directory.",
  );
}
for (const [name, content] of files) {
  const path = join(root, name);
  if (existsSync(path)) assert.equal(realpathSync(path), path);
  writeFileSync(path, content);
}
console.log("Staged " + files.size + " reviewed portal assets.");
