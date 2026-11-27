import type {
  Reporter,
  FullConfig,
  FullResult,
  Suite,
} from "@playwright/test/reporter";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export default class CaseReporter implements Reporter {
  dir: string;
  config!: FullConfig;
  suite!: Suite;
  constructor(options: { dir: string }) {
    this.dir = options.dir;
  }
  onBegin(config: FullConfig, suite: Suite) {
    this.config = config;
    this.suite = suite;
  }
  onEnd(result: FullResult) {
    const cases = this.suite.allTests().map((test) => {
      const attempts = test.results
        .filter((r) => r.workerIndex >= 0 || r.status !== "skipped")
        .map((r) => ({
          retry: r.retry,
          status: r.status,
          durationMs: r.duration,
        }));
      let status: string =
        attempts.at(-1)?.status ??
        (test.expectedStatus === "skipped" ? "skipped" : "notExecuted");
      if (test.outcome() === "flaky") status = "flaky";
      return {
        id: test.title.split(" ")[0],
        project: test.parent.project()?.name,
        engine:
          test.results.at(-1)?.annotations.find((a) => a.type === "engine")
            ?.description ?? null,
        observations: (test.results.at(-1)?.annotations ?? [])
          .filter((a) => a.type === "observation")
          .map((a) => JSON.parse(a.description!)),
        repeatIndex: test.repeatEachIndex,
        status,
        attempts,
        cleaned:
          test.results
            .at(-1)
            ?.annotations.some((a) => a.type === "isolation") ?? false,
      };
    });
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(
      join(this.dir, "summary.json"),
      JSON.stringify(
        {
          suite: process.env.CF_SUITE ?? "direct",
          startedAt: result.startTime,
          durationMs: result.duration,
          status: result.status,
          playwright: require("@playwright/test/package.json").version,
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          workers: this.config.workers,
          retries: this.config.projects[0].retries,
          projects: this.config.projects.map((p) => p.name),
          cases,
        },
        null,
        2,
      ) + "\n",
    );
  }
}
