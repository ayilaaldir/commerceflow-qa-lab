import {
  mkdirSync,
  realpathSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { localDir } from "../../apps/api/src/db.ts";
const parent = join(localDir, "automation-db");
function validateParent() {
  for (const dir of [localDir, parent]) {
    mkdirSync(dir, { recursive: true });
    if (realpathSync(dir) !== dir || lstatSync(dir).isSymbolicLink())
      throw Error("Unsafe isolation directory.");
  }
}
export function casePath(dir: string | undefined) {
  validateParent();
  if (
    !dir ||
    dirname(dir) !== parent ||
    !/^case-[a-zA-Z0-9]{6}$/.test(basename(dir)) ||
    realpathSync(dir) !== resolve(dir) ||
    lstatSync(dir).isSymbolicLink()
  )
    throw Error("Expected an owned temporary case directory.");
  return join(dir, "store.sqlite");
}
export function newCase() {
  validateParent();
  return mkdtempSync(join(parent, "case-"));
}
export function removeCase(dir: string) {
  casePath(dir);
  for (const name of readdirSync(dir)) {
    const file = join(dir, name),
      info = lstatSync(file);
    if (
      !/^store\.sqlite(?:-(?:wal|shm|journal))?$/.test(name) ||
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.nlink !== 1
    )
      throw Error("Unexpected fixture file. Cleanup stopped.");
    unlinkSync(file);
  }
  rmdirSync(dir);
}
