import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { Request } from "express";
import type { Database } from "./db.ts";
export type User = { id: number; email: string; role: "admin" | "customer" };
export function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + "." + scryptSync(password, salt, 64).toString("hex");
}
export function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(".");
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(hash, "hex"),
  );
}
export const ttl = 8 * 60 * 60 * 1000;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function sessionDigest(req: Request) {
  const match = /(?:^|;\s*)cf_session=([a-f0-9]{64})(?:;|$)/.exec(
    req.headers.cookie || "",
  );
  return match ? digest(match[1]) : "";
}
export function issueSession(db: Database, userId: number) {
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
    digest(token),
    userId,
    Date.now() + ttl,
  );
  return token;
}
export function currentUser(db: Database, req: Request) {
  return db
    .prepare(
      "SELECT u.id,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires_at>?",
    )
    .get(sessionDigest(req), Date.now()) as User | undefined;
}
