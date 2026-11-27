import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, realpathSync, lstatSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { casePath } from "../tests/fixtures/paths.ts";
import { createApp } from "../apps/api/dist/app.js";
import { seed } from "../apps/api/dist/seed.js";
import { issueSession, passwordHash } from "../apps/api/dist/auth.js";

if (!process.connected) throw Error("Expected an owning performance runner.");
const [, , directory, port, participantsText] = process.argv;
const participants = Number(participantsText);
if (!Number.isInteger(participants) || participants < 0 || participants > 20)
  throw Error("Invalid synthetic participant count.");
const path = casePath(directory);
writeFileSync(path, "", { flag: "wx" });
const file = lstatSync(path);
if (!file.isFile() || file.nlink !== 1 || realpathSync(path) !== path)
  throw Error("Expected a physical case-owned database.");
const db = new DatabaseSync(path);
db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000");
db.exec(
  readFileSync(new URL("../apps/api/sql/schema.sql", import.meta.url), "utf8"),
);
seed(db, {
  customer: randomBytes(24).toString("hex"),
  admin: randomBytes(24).toString("hex"),
});
const sessions = Array.from({ length: participants }, (_, index) => {
  const email = "performance-" + (index + 1) + "@buyer.test";
  const id = db
    .prepare(
      "INSERT INTO users (email,password_hash,role) VALUES (?,?,'customer')",
    )
    .run(email, passwordHash(randomBytes(24).toString("hex"))).lastInsertRowid;
  db.prepare("INSERT INTO carts (user_id) VALUES (?)").run(id);
  return issueSession(db, Number(id));
});
const initialStock = db
  .prepare("SELECT stock FROM products WHERE id=8")
  .get().stock;
const identity = randomBytes(24).toString("hex");
const { app } = createApp(db, () => "2026-01-15");
const server = createServer((req, res) => {
  if (req.headers["x-cf-performance-case"] !== identity) {
    res.writeHead(403).end();
    return;
  }
  if (req.url === "/api/health")
    res.setHeader("x-cf-performance-case", identity);
  app(req, res);
});
process.once("disconnect", () => {
  server.close();
  server.closeAllConnections();
  db.close();
});
server.listen(Number(port), "127.0.0.1");
await once(server, "listening");
process.send({
  port: server.address().port,
  identity,
  sessions,
  initialStock,
  database: db.prepare("PRAGMA database_list").get().file,
  pid: process.pid,
});
