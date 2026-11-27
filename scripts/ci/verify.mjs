import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { executeGate } from "./gate.mjs";

const npm = process.env.npm_execpath;
if (!npm) throw Error("Use npm run verify:phase5.");
const workflowNames = ["functional", "performance", "seeded"].map(
  (mode) => ".github/workflows/" + mode + ".yml",
);
const local = ".local/actionlint/actionlint.exe";
const executable = existsSync(local) ? local : "actionlint";
const lint = spawnSync(executable, [...workflowNames], {
  stdio: "inherit",
  windowsHide: true,
});
if (lint.error?.code === "ENOENT")
  throw Error(
    "Install actionlint or extract the Windows binary under .local/actionlint.",
  );
if (lint.status !== 0) {
  process.exitCode = lint.status ?? 1;
} else {
  const directory = "artifacts/phase-5/local-" + randomUUID();
  const commands = [
    [npm, "run", "lint"],
    [npm, "run", "typecheck"],
    [npm, "run", "test:evidence"],
    [npm, "run", "evidence:generate", "--", directory],
    [npm, "run", "evidence:validate", "--", directory],
  ];
  process.exitCode = executeGate(
    commands,
    (command) => {
      const result = spawnSync(process.execPath, command, {
        stdio: "inherit",
        windowsHide: true,
      });
      return { exit: result.status };
    },
    () => {},
  );
}
