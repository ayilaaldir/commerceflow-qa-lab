import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
const checks = readFileSync(
  join(process.cwd(), "tests/database/invariants.sql"),
  "utf8",
);
export function verifyIntegrity(db: DatabaseSync) {
  expect(db.prepare("PRAGMA query_only").get()?.query_only).toBe(1);
  expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
    "ok",
  );
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.prepare(checks).all()).toEqual([]);
}
export function available(db: DatabaseSync, id: number) {
  return Number(
    db.prepare("SELECT stock FROM products WHERE id=?").get(id)?.stock,
  );
}
export function orderCount(db: DatabaseSync) {
  return Number(db.prepare("SELECT COUNT(*) n FROM orders").get()?.n);
}
export function productNames(
  db: DatabaseSync,
  sql: string,
  ...params: (number | string)[]
) {
  return db
    .prepare(sql)
    .all(...params)
    .map((row) => String(row.name));
}
