import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
process.env.PLAYWRIGHT_BROWSERS_PATH = resolve(".local/pw-browsers");
const { chromium } = await import("@playwright/test");
const { default: AxeBuilder } = await import("@axe-core/playwright");

const dist = resolve("apps/evidence-portal/dist");
const prefix = "/commerceflow-qa-lab/";
const assets = readdirSync(dist, { recursive: true }).map((x) =>
  x.replaceAll("\\", "/"),
);
const publicFiles = assets.filter(
  (f) => f.includes("/") && /\.[a-z]+$/.test(f),
);
assert.ok(
  assets.every(
    (path) =>
      ["index.html", "assets", "evidence", "reference"].includes(path) ||
      publicFiles.includes(path),
  ),
);
assert.ok(
  publicFiles.every(
    (f) =>
      /^assets\/index-[\w-]+\.(js|css)$/.test(f) ||
      /^evidence\/(manifest|data)\.json$/.test(f) ||
      /^reference\/(architecture|automation|business-rules|ci-evidence|performance)\.md$/.test(
        f,
      ) ||
      /^reference\/(catalog|openapi|requirements)\.json$/.test(f) ||
      [
        "reference/storefront.png",
        "reference/third-party-notices.txt",
      ].includes(f),
  ),
  "Unexpected file in dist.",
);
assert.equal(publicFiles.filter((f) => !f.startsWith("assets/")).length, 12);
assert.equal(
  assets.filter((f) => /\.(?:zip|log|sqlite|map|env|webm|jpeg)$/i.test(f))
    .length,
  0,
);
const dataBytes = readFileSync(join(dist, "evidence/data.json"));
const evidence = JSON.parse(dataBytes);
const manifest = JSON.parse(readFileSync(join(dist, "evidence/manifest.json")));
assert.equal(
  createHash("sha256").update(dataBytes).digest("hex"),
  manifest.files[0].sha256,
);
const baseline = evidence.runs.find(
  (r) => r.id === evidence.latest["regression-local"].latestSuccessful,
);
const hosted = evidence.runs.filter((r) => r.context.environment === "github-actions");
const hostedRegression = hosted.find(
  (r) => r.id === evidence.latest["regression-github-actions"]?.latestSuccessful,
);
const shown = hostedRegression ?? baseline;
const published = process.argv.includes("--published");
const extensions = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  json: "application/json",
  png: "image/png",
  md: "text/plain",
  txt: "text/plain",
};
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const file = url.pathname.startsWith(prefix)
    ? url.pathname.slice(prefix.length) || "index.html"
    : "";
  if (!assets.includes(file) || !extensions[file.split(".").at(-1)]) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, { "Content-Type": extensions[file.split(".").at(-1)] })
    .end(readFileSync(join(dist, file)));
});
if (!published) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
}
const base = published
  ? "https://ayilaaldir.github.io" + prefix
  : "http://127.0.0.1:" + server.address().port + prefix;
const releaseAudit = process.argv.includes("--release-audit");
const proof = resolve(
  published ? "artifacts/phase-8c/public-browser" : releaseAudit ? "artifacts/phase-7/portal" : "docs/evidence/phase-6",
);
mkdirSync(proof, { recursive: true });
let browser;
const accessibility = [];
const contrast = [];
async function measure(
  page,
  name,
  selector,
  property = "color",
  minimum = 4.5,
) {
  const sample = await page
    .locator(selector)
    .first()
    .evaluate((element, property) => {
      const style = getComputedStyle(element);
      let background =
        property === "backgroundColor" ? element.parentElement : element;
      while (
        background &&
        getComputedStyle(background).backgroundColor === "rgba(0, 0, 0, 0)"
      )
        background = background.parentElement;
      return {
        foreground: style[property],
        background: background
          ? getComputedStyle(background).backgroundColor
          : "rgb(255, 255, 255)",
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
      };
    }, property);
  function luminance(color) {
    assert.match(color, /^rgb\(\d+, \d+, \d+\)$/);
    const digits = color
      .match(/\d+/g)
      .map(Number)
      .map((n) => n / 255);
    const linear = digits.map((v) =>
      v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
    );
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }
  const colors = [
    luminance(sample.foreground),
    luminance(sample.background),
  ].sort((a, b) => b - a);
  const ratio = (colors[0] + 0.05) / (colors[1] + 0.05);
  assert.ok(ratio >= minimum, name + " contrast " + ratio);
  if (property === "outlineColor")
    assert.ok(
      sample.outlineStyle !== "none" && parseFloat(sample.outlineWidth) >= 2,
    );
  contrast.push({
    name,
    ratio: Number(ratio.toFixed(2)),
    minimum,
    foreground: sample.foreground,
    background: sample.background,
  });
}
async function audit(page, name) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  accessibility.push({
    name,
    violations: result.violations.map((r) => r.id),
    incomplete: result.incomplete.map((r) => r.id),
    ...(releaseAudit
      ? {
          contrastReview: result.incomplete
            .filter((rule) => rule.id === "color-contrast")
            .flatMap((rule) =>
              rule.nodes.map((node) => ({
                target: node.target,
                reason: node.any.map(
                  (check) => check.data?.messageKey ?? check.id,
                ),
              })),
            ),
        }
      : {}),
  });
  assert.deepEqual(
    result.violations.map((r) => [r.id, r.nodes.map((n) => n.target)]),
    [],
    name + " axe violations",
  );
  if (releaseAudit)
    assert.ok(
      !result.incomplete.some((rule) => rule.id === "color-contrast"),
      name + " still has incomplete contrast findings",
    );
}
async function heading(page, name) {
  await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
}
async function noOverflow(page) {
  const bounds = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  assert.ok(bounds.scroll <= bounds.width, JSON.stringify(bounds));
}
async function go(page, label, headingName = label) {
  if (await page.getByRole("button", { name: "Open navigation" }).isVisible())
    await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: label, exact: true })
    .click();
  await heading(page, headingName);
  await noOverflow(page);
}
try {
  browser = await chromium.launch();
  const desktopContext = await browser.newContext({
    viewport: { width: 1440, height: 1050 },
  });
  const page = await desktopContext.newPage();
  const faults = [];
  page.on("pageerror", (error) => faults.push(error.message));
  page.on("console", (event) => {
    if (event.type() === "error") faults.push(event.text());
  });
  await page.goto(base);
  await heading(page, "Quality evidence at a glance");
  await page.getByText("Distinct cases executed", { exact: true }).waitFor();
  assert.ok(
    (await page.locator(".metrics").innerText()).includes(
      String(shown.totals.uniqueExecuted),
    ),
  );
  assert.ok(
    (await page.locator(".metrics").innerText()).includes(
      String(shown.totals.executedInstances),
    ),
  );
  assert.equal(
    await page
      .locator(".storefront")
      .evaluate(async (img) => {
        await img.decode();
        return img.complete && img.naturalWidth > 0;
      }),
    true,
  );
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent),
    "Skip to main content",
  );
  await page.keyboard.press("Enter");
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "main-content",
  );
  await audit(page, "desktop overview");
  await noOverflow(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: join(proof, "overview-desktop.png"),
    animations: "disabled",
  });

  await go(page, "Test Executions", "Test executions");
  await page.getByLabel("Search cases").fill("API-ORD-005");
  await page.getByText("1 of 135 instances", { exact: true }).waitFor();
  await page
    .getByText(
      "Replayed success returns the original order even after cart clearing",
      { exact: true },
    )
    .waitFor();
  await page.getByLabel("Test type").selectOption("API");
  assert.equal(
    await page
      .getByRole("region", { name: "Test instances table" })
      .getByRole("row")
      .count(),
    2,
  );
  await page.getByLabel("Search cases").fill("");
  await page.getByLabel("Test type").selectOption("");
  if (releaseAudit) {
    await measure(page, "Executions table header", ".table-wrap th");
    await measure(page, "Executions select text", ".filters select");
    await measure(
      page,
      "Executions control boundary",
      ".filters select",
      "borderTopColor",
      3,
    );
    await measure(page, "Passing run label", ".run-row .status.good");
    await measure(page, "Failed run label", ".run-row .status.bad");
    await page.getByLabel("Environment").focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await page
        .getByLabel("Select execution")
        .evaluate((el) => el.matches(":focus-visible")),
      true,
    );
    await measure(
      page,
      "Keyboard focus indicator",
      ".filters select:focus-visible",
      "outlineColor",
      3,
    );
  }
  await audit(page, "desktop executions");
  await page.getByLabel("Environment").selectOption("github-actions");
  if (hostedRegression) {
    const history = page.locator(".run-history");
    await history.getByText("Latest successful regression", { exact: false }).waitFor();
    await history.getByText("Latest completed regression", { exact: false }).waitFor();
    assert.equal(await history.getByRole("button").count(), hosted.length);
    const successLink = page.getByRole("link", { name: "GitHub Actions run #" + hostedRegression.context.actions.runId });
    assert.equal(await successLink.getAttribute("href"), "https://github.com/ayilaaldir/commerceflow-qa-lab/actions/runs/" + hostedRegression.context.actions.runId);
    for (const failed of hosted.filter((r) => r.kind === "regression" && r.status === "failed")) {
      await page.getByLabel("Select execution").selectOption(failed.id);
      await page.getByRole("link", { name: "GitHub Actions run #" + failed.context.actions.runId }).waitFor();
      await page.locator("code").filter({ hasText: failed.context.commit.slice(0, 12) }).first().waitFor();
    }
  } else {
    await page.getByText("No hosted GitHub Actions evidence is available.", { exact: true }).waitFor();
  }

  await go(page, "Requirements Coverage", "Requirements coverage");
  await page.getByLabel("Risk").selectOption("critical");
  await page.getByText("10 of 20 requirements", { exact: true }).waitFor();
  await page.getByLabel("Search requirements").fill("ORD-004");
  await page.getByText("1 of 20 requirements", { exact: true }).waitFor();
  await go(page, "API Testing", "API testing");
  await page.getByText("19 operations under /api", { exact: true }).waitFor();
  await page.getByLabel("API area").selectOption("Administration");
  const apiTable = page.getByRole("region", { name: "API operation table" });
  assert.equal(
    await apiTable.getByText("Administrator session", { exact: true }).count(),
    2,
  );
  await go(page, "Performance", "Performance laboratory");
  const chart = page.getByRole("list", { name: "Catalog throughput" });
  const load = evidence.runs
    .filter((r) => r.kind === "performance" && r.scenario === "load")
    .at(-1);
  assert.ok(
    (await chart.innerText()).includes(
      load.metrics.requestsPerSecond.toFixed(2),
    ),
  );
  await page.getByLabel("Workload").selectOption("transactions");
  const checkout = evidence.runs
    .filter((r) => r.kind === "performance" && r.scenario === "transactions")
    .at(-1);
  assert.ok(
    (
      await page
        .getByRole("region", { name: "Latency percentiles table" })
        .innerText()
    ).includes(checkout.metrics.endpointLatencyMs["p(95)"].toFixed(2)),
  );
  await page.getByText(/Exit 99/).waitFor();
  if (releaseAudit) {
    await measure(page, "Performance select text", ".filters select");
    await measure(
      page,
      "Performance control boundary",
      ".filters select",
      "borderTopColor",
      3,
    );
    await measure(
      page,
      "Chart reading",
      ".bar-chart li div:first-child > span",
    );
    await measure(
      page,
      "Chart bar against track",
      ".bar-track > i",
      "backgroundColor",
      3,
    );
    await measure(page, "Threshold failure label", ".probe .status.bad");
  }
  await audit(page, "desktop performance");
  await page.screenshot({
    path: join(proof, "performance-desktop.png"),
    animations: "disabled",
  });
  const hostedSmoke = hosted.find((r) => r.kind === "performance" && r.scenario === "smoke");
  if (hostedSmoke) {
    await page.getByLabel("Execution environment").selectOption("github-actions");
    await page.getByText("No measured run is available for this workload and environment.", { exact: true }).waitFor();
    await page.getByLabel("Workload").selectOption("smoke");
    await page.getByRole("link", { name: "GitHub Actions run #" + hostedSmoke.context.actions.runId }).waitFor();
    assert.ok((await page.getByRole("region", { name: "Latency percentiles table" }).innerText()).includes(hostedSmoke.metrics.endpointLatencyMs["p(95)"].toFixed(2)));
  }

  await go(page, "Defect Laboratory", "Defect laboratory");
  await page
    .getByRole("heading", { name: "Genuine accessibility findings" })
    .waitFor();
  assert.equal(
    await page
      .getByRole("heading", { name: "Corrected variant", exact: true })
      .count(),
    3,
  );
  await go(page, "Architecture and CI/CD");
  await page
    .getByText(hosted.length ? "Hosted records available" : "No hosted execution records", { exact: true })
    .waitFor();
  await go(page, "Documentation");
  for (const link of await page.locator("main a[download]").all()) {
    const href = await link.getAttribute("href");
    assert.ok(href.startsWith(base));
    assert.equal((await fetch(href)).status, 200);
  }

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  await mobile.goto(base);
  await heading(mobile, "Quality evidence at a glance");
  await noOverflow(mobile);
  await audit(mobile, "390px mobile overview");
  await mobile.screenshot({
    path: join(proof, "overview-mobile.png"),
    animations: "disabled",
  });
  await go(mobile, "Test Executions", "Test executions");
  assert.equal(
    await mobile
      .getByRole("button", { name: "Open navigation" })
      .getAttribute("aria-expanded"),
    "false",
  );
  assert.ok(
    await mobile
      .getByRole("region", { name: "Test instances table" })
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  );
  await mobile.setViewportSize({ width: 360, height: 780 });
  await go(mobile, "Requirements Coverage", "Requirements coverage");
  await go(mobile, "Performance", "Performance laboratory");
  await go(mobile, "Defect Laboratory", "Defect laboratory");
  assert.deepEqual(faults, []);
  await mobile.close();

  const degraded = await browser.newPage();
  await degraded.route("**/evidence/manifest.json", (r) =>
    r.fulfill({ status: 404 }),
  );
  await degraded.goto(base);
  await degraded
    .getByRole("heading", { name: "Evidence unavailable", exact: true })
    .waitFor();
  await degraded.unroute("**/evidence/manifest.json");
  await degraded.route("**/evidence/manifest.json", (r) =>
    r.fulfill({ json: { schemaVersion: 999 } }),
  );
  await degraded.getByRole("button", { name: "Retry evidence load" }).click();
  await degraded
    .getByText("This evidence schema version is unsupported.", { exact: true })
    .waitFor();
  await degraded.unroute("**/evidence/manifest.json");
  await degraded.getByRole("button", { name: "Retry evidence load" }).click();
  await heading(degraded, "Quality evidence at a glance");
  const hostedFixture = structuredClone(evidence);
  const hostContext = {
    ...baseline.context,
    environment: "github-actions",
    platform: "linux",
    commit: "a".repeat(40),
    actions: { runId: "1", attempt: "1", job: "verify", event: "pull_request" },
  };
  const failed = {
    ...baseline,
    id: "fixture-hosted-failure",
    status: "failed",
    context: hostContext,
  };
  const incomplete = {
    ...failed,
    id: "fixture-hosted-incomplete",
    status: "incomplete",
    finishedAt: null,
    startedAt: new Date(Date.parse(failed.startedAt) + 60_000).toISOString(),
  };
  hostedFixture.runs.push(failed, incomplete);
  hostedFixture.latest["regression-github-actions"] = {
    latest: incomplete.id,
    latestCompleted: failed.id,
    latestSuccessful: null,
  };
  const payload = JSON.stringify(hostedFixture);
  await degraded.route("**/evidence/manifest.json", (r) =>
    r.fulfill({
      json: {
        ...manifest,
        files: [
          {
            path: "data.json",
            sha256: createHash("sha256").update(payload).digest("hex"),
          },
        ],
      },
    }),
  );
  await degraded.route("**/evidence/data.json", (r) =>
    r.fulfill({ body: payload, contentType: "application/json" }),
  );
  await degraded.goto(base + "#/runs");
  await degraded.reload();
  await degraded.getByLabel("Environment").selectOption("github-actions");
  await degraded
    .getByRole("button", { name: /Latest completed regression/ })
    .getByText("Failed", { exact: true })
    .waitFor();
  await degraded
    .getByRole("button", { name: /Latest regression/ })
    .getByText("Incomplete", { exact: true })
    .waitFor();
  await degraded.close();
  await page.close();
  const result = JSON.stringify(
    {
      executedAt: new Date().toISOString(),
      browser: browser.version(),
      target: published ? base : "local static server",
      staticSubpath: prefix,
      desktop: [1440, 1050],
      mobile: [
        [390, 844],
        [360, 780],
      ],
      views: 8,
      screenshots: 3,
      accessibility,
      ...(releaseAudit ? { contrast } : {}),
    },
    null,
    2,
  );
  writeFileSync(join(proof, "browser-verification.json"), result + "\n");
  console.log(result);
} finally {
  await browser?.close();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}
