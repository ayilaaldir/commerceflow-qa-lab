import {
  test as base,
  expect,
  type APIRequestContext,
  type APIResponse,
} from "@playwright/test";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { root } from "../../apps/api/src/db.ts";
import { adminEmail, seed } from "../../apps/api/src/seed.ts";
import { newCustomer } from "../data/shop.ts";
import { casePath, newCase, removeCase } from "../fixtures/paths.ts";

function start(dir: string) {
  const child = fork(join(root, "tests/concurrency/listener.ts"), [dir], {
    execArgv: [],
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const exit = once(child, "exit");
  return { child, exit };
}
type Peer = ReturnType<typeof start>;
function ensureCleanup(results: PromiseSettledResult<unknown>[]) {
  const failures = results
    .filter((r) => r.status === "rejected")
    .map((r) => r.reason);
  if (failures.length)
    throw new AggregateError(failures, "Test environment teardown failed.");
}
function messages(
  child: ChildProcess,
  accepts: (msg: unknown) => boolean,
  count = 1,
) {
  return new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(
      () => finish(new Error("Timed out at test listener barrier.")),
      9000,
    );
    function finish(error?: Error, value?: unknown) {
      clearTimeout(timeout);
      child.off("message", receive);
      child.off("exit", closed);
      if (error) reject(error);
      else resolve(value);
    }
    function closed() {
      finish(Error("Test listener exited unexpectedly."));
    }
    function receive(msg: unknown) {
      if (accepts(msg) && --count === 0) finish(undefined, msg);
    }
    child.on("message", receive);
    child.once("exit", closed);
  });
}
type Action = { peer: number; run: () => Promise<APIResponse> };
type Cluster = {
  db: DatabaseSync;
  admins: APIRequestContext[];
  customers: APIRequestContext[];
  pids: number[];
  race: (actions: Action[]) => Promise<APIResponse[]>;
};
export const test = base.extend<{ cluster: Cluster }>({
  cluster: async ({ playwright }, use, info) => {
    const dir = newCase(),
      path = casePath(dir);
    const peers: Peer[] = [],
      contexts: APIRequestContext[] = [];
    let reader: DatabaseSync | undefined;
    try {
      writeFileSync(path, "", { flag: "wx" });
      const writer = new DatabaseSync(path);
      const passwords = {
        admin: randomBytes(16).toString("hex"),
        customer: randomBytes(16).toString("hex"),
      };
      try {
        writer.exec("PRAGMA foreign_keys=ON");
        writer.exec(
          readFileSync(join(root, "apps/api/sql/schema.sql"), "utf8"),
        );
        seed(writer, passwords);
      } finally {
        writer.close();
      }
      const origins: string[] = [];
      for (let i = 0; i < 2; i++) {
        const peer = start(dir);
        peers.push(peer);
        const ready = (await messages(
          peer.child,
          (msg) => typeof msg === "object" && msg !== null && "database" in msg,
        )) as { port: number; database: string; pid: number };
        expect(ready.database).toBe(path);
        expect(ready.pid).toBe(peer.child.pid);
        const origin = "http://127.0.0.1:" + ready.port;
        await expect
          .poll(
            async () =>
              (
                await (
                  await fetch(origin + "/api/health", {
                    signal: AbortSignal.timeout(1500),
                  })
                ).json()
              ).status,
          )
          .toBe("ok");
        origins.push(origin);
      }
      async function context(index: number) {
        const ctx = await playwright.request.newContext({
          baseURL: origins[index % 2],
          timeout: 12000,
        });
        contexts.push(ctx);
        return ctx;
      }
      const admins: APIRequestContext[] = [],
        customers: APIRequestContext[] = [];
      for (let i = 0; i < 2; i++) {
        const ctx = await context(i);
        expect(
          (
            await ctx.post("/api/auth/login", {
              data: { email: adminEmail, password: passwords.admin },
            })
          ).status(),
        ).toBe(200);
        admins.push(ctx);
      }
      for (let i = 0; i < 3; i++) {
        const ctx = await context(i);
        expect(
          (
            await ctx.post("/api/auth/register", { data: newCustomer() })
          ).status(),
        ).toBe(201);
        customers.push(ctx);
      }
      reader = new DatabaseSync(path, { readOnly: true });
      reader.exec("PRAGMA query_only=ON");
      const pids = peers.map((p) => p.child.pid!);
      expect(new Set(pids).size).toBe(2);
      async function race(actions: Action[]) {
        const counts = peers.map(
          (_, i) => actions.filter((a) => a.peer === i).length,
        );
        if (counts.some((n) => n < 1))
          throw Error("Both peers must participate.");
        const armed = peers.map((p) =>
          messages(p.child, (msg) => msg === "armed"),
        );
        peers.forEach((p) => p.child.send("arm"));
        await Promise.all(armed);
        const arrived = peers.map((p, i) =>
          messages(p.child, (msg) => msg === "arrived", counts[i]),
        );
        const responses = Promise.all(actions.map((a) => a.run()));
        // Failed dispatch breaks the rendezvous immediately. Always unblock both servers.
        try {
          await Promise.race([
            Promise.all(arrived),
            responses.then(() => {
              throw Error("Request bypassed barrier.");
            }),
          ]);
        } finally {
          peers.forEach((p) => {
            if (p.child.connected) p.child.send("release");
          });
        }
        return responses;
      }
      await use({ db: reader, admins, customers, pids, race });
    } finally {
      reader?.close();
      const shutdown = await Promise.allSettled(
        peers.map(async ({ child, exit }) => {
          if (child.connected) child.disconnect();
          if (child.exitCode === null && child.signalCode === null) {
            const timer = setTimeout(() => child.kill(), 2000);
            try {
              await exit;
            } finally {
              clearTimeout(timer);
            }
          }
        }),
      );
      const disposed = await Promise.allSettled(
        contexts.map((c) => c.dispose()),
      );
      removeCase(dir);
      ensureCleanup([...shutdown, ...disposed]);
      info.annotations.push({
        type: "isolation",
        description:
          "Both API processes exited and shared case directory removed",
      });
    }
  },
});
export { expect };
