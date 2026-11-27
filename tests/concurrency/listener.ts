import { once } from "node:events";
import { createServer } from "node:http";
import { lstatSync, realpathSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { casePath } from "../fixtures/paths.ts";
import { createApp } from "../../apps/api/src/app.ts";

if (!process.send) throw Error("A test parent is required.");
const path = casePath(process.argv[2]);
const stat = lstatSync(path);
if (!stat.isFile() || stat.nlink !== 1 || realpathSync(path) !== path)
  throw Error("Expected a physical case-owned SQLite file.");
const db = new DatabaseSync(path);
db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000");
const database = db
  .prepare("PRAGMA database_list")
  .all()
  .find((row) => row.name === "main")?.file;
if (database !== path) throw Error("Unexpected SQLite connection.");
const { app } = createApp(db, () => "2026-01-15");
let armed = false;
const waiting: (() => void)[] = [];
process.on("message", (command) => {
  if (command === "arm") {
    armed = true;
    process.send!("armed");
  } else if (command === "release") {
    armed = false;
    waiting.splice(0).forEach((dispatch) => dispatch());
  }
});
const server = createServer((req, res) => {
  if (armed) {
    waiting.push(() => app(req, res));
    process.send!("arrived");
  } else app(req, res);
});
process.once("disconnect", () => {
  server.close();
  server.closeAllConnections();
  db.close();
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (!address || typeof address === "string")
  throw Error("Missing TCP listener.");
process.send({ port: address.port, database, pid: process.pid });
