import express from "express";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { openDatabase, root } from "./db.ts";
import { localPasswords, seed } from "./seed.ts";
const port = Number(process.env.API_PORT || 4100);
const day = process.env.LAB_DATE || "2026-01-15";
if (
  !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
  new Date(day + "T00:00:00Z").toISOString().slice(0, 10) !== day
)
  throw new Error("LAB_DATE must be a valid ISO calendar date.");
const target = process.env.LAB_DB || "dev";
if (target !== "dev" && target !== "test")
  throw new Error("LAB_DB must be dev or test.");
const db = openDatabase(target);
if (!db.prepare("SELECT 1 FROM categories LIMIT 1").get())
  seed(db, localPasswords(target));
const { app } = createApp(db, () => day);
const dist = join(root, "apps", "storefront", "dist");
if (existsSync(join(dist, "index.html"))) {
  app.use(express.static(dist));
  app.get("/{*path}", (_req, res) => res.sendFile(join(dist, "index.html")));
}
const server = createServer(app);
server.once("error", (error) => {
  console.error("API startup failed:", error.message);
  db.close();
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log("CommerceFlow API at http://127.0.0.1:" + port + "/api/health"),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () =>
    server.close(() => {
      db.close();
      process.exit(0);
    }),
  );
