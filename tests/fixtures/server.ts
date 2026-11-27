import express from "express";
import { createServer, type Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { root } from "../../apps/api/src/db.ts";
import { createApp } from "../../apps/api/src/app.ts";
import { seed } from "../../apps/api/src/seed.ts";
import { casePath } from "./paths.ts";
if (!process.send)
  throw Error("Fixture server requires an owning test process.");
const [dir, apiPort, uiPort] = process.argv.slice(2);
const path = casePath(dir);
writeFileSync(path, "", { flag: "wx" });
const db = new DatabaseSync(path);
db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000");
db.exec(readFileSync(join(root, "apps/api/sql/schema.sql"), "utf8"));
const passwords = {
  customer: randomBytes(18).toString("hex"),
  admin: randomBytes(18).toString("hex"),
};
seed(db, passwords);
const { app } = createApp(db, () => "2026-01-15");
const dist = join(root, "apps/storefront/dist");
if (!existsSync(join(dist, "index.html")))
  throw Error("Build the storefront with npm run build first.");
app.use(express.static(dist));
app.get("/{*path}", (_req, res) => res.sendFile(join(dist, "index.html")));
const listeners: Server[] = [];
process.once("disconnect", () => {
  for (const listener of listeners) {
    listener.close();
    listener.closeAllConnections();
  }
  db.close();
});
async function listen(port: string) {
  const server = createServer(app);
  listeners.push(server);
  server.listen(Number(port), "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("Missing test listener.");
  return "http://127.0.0.1:" + address.port;
}
const api = await listen(apiPort);
const ui = uiPort === apiPort ? api : await listen(uiPort);
process.send({ apiURL: api, uiURL: ui, passwords });
