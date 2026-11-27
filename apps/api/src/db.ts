import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const root = realpathSync(
  fileURLToPath(new URL("../../../", import.meta.url)),
);
export type Database = DatabaseSync;
const appId = 1128678449;
export const localDir = join(root, ".local");
export function checkLocalFile(name: string) {
  mkdirSync(localDir, { recursive: true });
  if (
    lstatSync(localDir).isSymbolicLink() ||
    realpathSync(localDir) !== localDir
  )
    throw new Error("Expected the physical workspace .local directory.");
  const path = join(localDir, name);
  if (existsSync(path)) {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
      throw new Error("Expected a regular workspace-owned local file.");
  }
  return path;
}
export function transaction<T>(db: Database, action: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = action();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function openDatabase(target: "dev" | "test" | "memory") {
  if (!["dev", "test", "memory"].includes(target))
    throw new Error("Unknown database target.");
  const filename = "commerceflow-" + target + ".sqlite";
  const path = target === "memory" ? ":memory:" : checkLocalFile(filename);
  if (target !== "memory") {
    for (const suffix of ["-wal", "-shm", "-journal"])
      checkLocalFile(filename + suffix);
  }
  const db = new DatabaseSync(path);
  try {
    const identity = db.prepare("PRAGMA application_id").get()?.application_id;
    if (
      identity !== appId &&
      (identity !== 0 ||
        db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get())
    )
      throw new Error(
        "This database is not an identified CommerceFlow lab database.",
      );
    db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
    const schema = readFileSync(
      new URL("../sql/schema.sql", import.meta.url),
      "utf8",
    );
    transaction(db, () => {
      db.exec(schema);
      db.exec("PRAGMA application_id=" + appId);
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
