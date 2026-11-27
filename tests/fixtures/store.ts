import {
  test as base,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { casePath, newCase, removeCase } from "./paths.ts";
import { adminEmail, customerEmail } from "../../apps/api/src/seed.ts";
import { root } from "../../apps/api/src/db.ts";
type Ready = {
  apiURL: string;
  uiURL: string;
  passwords: { customer: string; admin: string };
};
type Lab = Ready & { db: DatabaseSync };
function port(setting: string | undefined, index: number) {
  if (!setting) return "0";
  const u = new URL(setting),
    value = Number(u.port) + index;
  if (
    u.protocol !== "http:" ||
    u.hostname !== "127.0.0.1" ||
    u.username ||
    u.password ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    !u.port ||
    value < 1024 ||
    value > 65535 ||
    [4100, 5173].includes(value)
  )
    throw Error("Choose an unused loopback test origin.");
  return String(value);
}
export async function authenticate(
  ctx: APIRequestContext,
  lab: Lab,
  role: "customer" | "admin" = "customer",
) {
  const response = await ctx.post("/api/auth/login", {
    data: {
      email: role === "customer" ? customerEmail : adminEmail,
      password: lab.passwords[role],
    },
  });
  expect(response.status()).toBe(200);
}
export const test = base.extend<{
  lab: Lab;
  customer: APIRequestContext;
  admin: APIRequestContext;
  shopper: Page;
}>({
  // Playwright requires fixture dependencies to be destructured, including an empty dependency list.
  // eslint-disable-next-line no-empty-pattern
  lab: async ({}, use, info) => {
    if (process.env.CF_SUITE === "seeded" && info.project.name !== "corrected")
      throw Error("Seeded variants require the dedicated regression project.");
    const apiPort = port(process.env.CF_API_BASE_URL, info.parallelIndex),
      uiPort = port(process.env.CF_UI_BASE_URL, info.parallelIndex);
    const dir = newCase();
    const child = fork(
      join(root, "tests/fixtures/server.ts"),
      [dir, apiPort, process.env.CF_UI_BASE_URL ? uiPort : apiPort],
      {
        execArgv:
          process.env.CF_SUITE === "seeded"
            ? ["--import", "./tests/defects/variant.mjs"]
            : [],
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      },
    );
    const ended = once(child, "exit");
    let db: DatabaseSync | undefined;
    let startupError = "";
    child.stderr?.on("data", (chunk) => {
      startupError += String(chunk).slice(0, 500);
    });
    try {
      const ready = await Promise.race([
        once(child, "message").then(([r]) => r as Ready),
        ended.then(() => {
          throw Error("Test server exited during startup. " + startupError);
        }),
      ]);
      await expect
        .poll(async () => {
          const r = await fetch(ready.apiURL + "/api/health", {
            signal: AbortSignal.timeout(2000),
          });
          return (await r.json()).status;
        })
        .toBe("ok");
      db = new DatabaseSync(casePath(dir), { readOnly: true });
      db.exec("PRAGMA query_only=ON");
      await use({ ...ready, db });
    } finally {
      db?.close();
      if (child.connected) child.disconnect();
      if (child.exitCode === null && child.signalCode === null) {
        const timer = setTimeout(() => child.kill(), 3000);
        try {
          await ended;
        } finally {
          clearTimeout(timer);
        }
      }
      removeCase(dir);
      info.annotations.push({
        type: "isolation",
        description: "Server exited and case directory removed",
      });
    }
  },
  baseURL: async ({ lab }, use) => use(lab.uiURL),
  page: async ({ page }, use, info) => {
    const browser = page.context().browser();
    if (browser)
      info.annotations.push({
        type: "engine",
        description: browser.browserType().name() + " " + browser.version(),
      });
    await use(page);
  },
  request: async ({ playwright, lab }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: lab.apiURL });
    try {
      await use(ctx);
    } finally {
      await ctx.dispose();
    }
  },
  customer: async ({ playwright, lab }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: lab.apiURL });
    try {
      await authenticate(ctx, lab);
      await use(ctx);
    } finally {
      await ctx.dispose();
    }
  },
  admin: async ({ playwright, lab }, use) => {
    const ctx = await playwright.request.newContext({ baseURL: lab.apiURL });
    try {
      await authenticate(ctx, lab, "admin");
      await use(ctx);
    } finally {
      await ctx.dispose();
    }
  },
  shopper: async ({ page, lab }, use) => {
    await authenticate(page.request, lab);
    await use(page);
  },
});
export { expect };
