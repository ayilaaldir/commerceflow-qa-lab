import { z } from "zod";

const text = z.string().min(1);
const count = z.int().nonnegative();
const measurement = z.number().finite().nonnegative();
const time = z.iso.datetime();
const digest = z.hash("sha256");
const status = z.enum([
  "passed",
  "failed",
  "flaky",
  "skipped",
  "timedOut",
  "timedout",
  "interrupted",
  "notExecuted",
  "incomplete",
  "threshold-failed",
  "execution-error",
]);
const context = z
  .object({
    environment: z.enum(["local", "github-actions"]),
    platform: text,
    arch: text,
    node: text,
    commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .nullable(),
    actions: z
      .object({ runId: text, attempt: text, job: text, event: text })
      .nullable(),
  })
  .refine(
    (row) => (row.environment === "github-actions") === Boolean(row.actions),
  );
const source = z.object({ reference: text, sha256: digest });
const run = z.object({
  id: text,
  status,
  startedAt: time,
  finishedAt: time.nullable(),
  context,
  sources: z.array(source),
  tools: z.array(z.object({ name: text, version: text })).optional(),
});
const test = z.object({
  id: text,
  project: text,
  repeat: count,
  status,
  attempts: z.array(
    z.object({ retry: count, status, durationMs: measurement }),
  ),
  engine: text.nullable(),
  cleaned: z.boolean().nullable(),
});
const requirements = z.object({
  counts: z.object({
    total: count,
    mapped: count,
    passing: count,
    verified: count,
    critical: count,
    criticalVerified: count,
  }),
  results: z.array(
    z.object({
      id: text,
      statement: text,
      risk: z.enum(["low", "medium", "high", "critical"]),
      mapped: z.array(text),
      passing: z.array(text),
      failing: z.array(text),
      status: text,
    }),
  ),
});
const audit = z.object({
  id: text,
  page: text,
  axe: text,
  status,
  passedRules: count,
  standards: z.array(text),
  incomplete: z.array(text),
  violations: z.array(
    z.object({ rule: text, impact: text.nullable(), nodes: count }),
  ),
});
const regression = run.extend({
  kind: z.literal("regression"),
  inventory: z.array(
    z.object({ id: text, requirements: z.array(text), level: text }),
  ),
  instances: z.array(test),
  totals: z.object({
    declaredInstances: count,
    uniqueExecuted: count,
    executedInstances: count,
    attempts: count,
    retries: count,
    outcomes: z.object({
      passed: count,
      failed: count,
      flaky: count,
      skipped: count,
      timedOut: count,
      interrupted: count,
      notExecuted: count,
    }),
  }),
  requirements,
  browsers: z.array(
    z.object({
      id: text,
      project: text,
      repeat: count,
      engine: text.nullable(),
      status,
      viewport: z.object({ width: count, height: count }).nullable(),
    }),
  ),
  accessibility: z.array(audit),
});
const latency = z.object({
  avg: measurement,
  med: measurement,
  "p(90)": measurement,
  "p(95)": measurement,
  "p(99)": measurement,
});
const performance = run.extend({
  kind: z.enum(["performance", "threshold-probe"]),
  scenario: text,
  exitCode: count.nullable(),
  application: z.object({ version: text, mode: text }),
  workload: z.object({
    peakVus: count,
    pauseMs: count,
    schedule: z.discriminatedUnion("executor", [
      z.object({
        executor: z.literal("constant-vus"),
        vus: count,
        duration: text,
      }),
      z.object({
        executor: z.literal("ramping-vus"),
        startVUs: count,
        stages: z.array(z.object({ duration: text, target: count })),
      }),
      z.object({
        executor: z.literal("per-vu-iterations"),
        vus: count,
        iterations: count,
        maxDuration: text,
      }),
    ]),
  }),
  metrics: z
    .object({
      durationMs: measurement,
      requests: count,
      requestsPerSecond: measurement,
      unexpectedErrorRate: measurement.max(1),
      businessCheckRate: measurement.max(1),
      expectedDeclineResponses: count,
      latencyMs: latency,
      endpointLatencyMs: latency,
      endpointScope: text,
      thresholds: z.array(
        z.object({ metric: text, expression: text, passed: z.boolean() }),
      ),
    })
    .nullable(),
});
const seeded = run.extend({
  kind: z.literal("seeded"),
  detections: z.array(
    z.object({
      id: text,
      classification: z.literal("intentionally seeded"),
      test: text,
      requirements: z.array(text),
      variants: z.array(
        z.object({
          id: text,
          mode: z.enum(["faulty", "corrected"]),
          status: text,
          exitCode: count.nullable(),
          observation: z
            .object({
              metric: text,
              expected: measurement,
              actual: measurement,
            })
            .nullable(),
        }),
      ),
    }),
  ),
});
export const evidenceSchema = z
  .object({
    schemaVersion: z.literal(1),
    project: z.object({
      name: text,
      system: text,
      requirements: count,
      criticalRequirements: count,
    }),
    runs: z.array(
      z.discriminatedUnion("kind", [
        regression,
        performance,
        seeded,
        run.extend({
          kind: z.literal("investigation"),
          suite: text,
          counts: z.record(text, count),
        }),
        run.extend({
          kind: z.literal("job"),
          mode: text,
          issues: z.array(z.object({ stage: text, code: text })),
        }),
      ]),
    ),
    genuineDefects: z.array(
      z.object({
        id: text,
        classification: z.literal("genuine"),
        title: text,
        status: text,
        tests: z.array(text),
        requirements: z.array(text),
        affectedAudits: z.array(z.object({ id: text, run: text, rule: text })),
        source,
      }),
    ),
    accessibilityHistory: z.array(
      z.object({
        id: text,
        startedAt: time,
        context,
        source,
        audits: z.array(audit),
      }),
    ),
    latest: z.record(
      text,
      z.object({
        latest: text.nullable(),
        latestCompleted: text.nullable(),
        latestSuccessful: text.nullable(),
      }),
    ),
  })
  .superRefine((data, ctx) => {
    const runs = new Map(data.runs.map((r) => [r.id, r]));
    if (runs.size !== data.runs.length)
      ctx.addIssue({ code: "custom", message: "Duplicate run identifier." });
    for (const [group, pointers] of Object.entries(data.latest)) {
      for (const [name, id] of Object.entries(pointers)) {
        if (!id) continue;
        const row = runs.get(id);
        if (
          !row ||
          group !== row.kind + "-" + row.context.environment ||
          (name === "latestSuccessful" && row.status !== "passed") ||
          (name === "latestCompleted" &&
            (!row.finishedAt || row.status === "incomplete"))
        )
          ctx.addIssue({
            code: "custom",
            message: "Invalid latest run reference.",
          });
      }
    }
    for (const row of data.runs) {
      if (row.kind !== "regression") continue;
      const attempted = row.instances.filter((t) => t.attempts.length);
      const outcomes = Object.entries(row.totals.outcomes);
      if (
        row.instances.length !== row.totals.declaredInstances ||
        attempted.length !== row.totals.executedInstances ||
        new Set(attempted.map((t) => t.id)).size !==
          row.totals.uniqueExecuted ||
        attempted.flatMap((t) => t.attempts).length !== row.totals.attempts ||
        attempted.flatMap((t) => t.attempts).filter((a) => a.retry > 0)
          .length !== row.totals.retries ||
        outcomes.some(
          ([key, value]) =>
            row.instances.filter((t) => t.status === key).length !== value,
        )
      )
        ctx.addIssue({
          code: "custom",
          message: "Inconsistent regression totals.",
        });
    }
  });
const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: time,
  files: z.tuple([z.object({ path: z.literal("data.json"), sha256: digest })]),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export type Run = Evidence["runs"][number];
export type Regression = Extract<Run, { kind: "regression" }>;
export type Performance = z.infer<typeof performance>;
export type Seeded = Extract<Run, { kind: "seeded" }>;
export type EvidenceState =
  | { kind: "loading" }
  | { kind: "ready"; data: Evidence; generatedAt: string }
  | { kind: "unavailable"; reason: string }
  | { kind: "invalid"; reason: string };

class Missing extends Error {}
class Invalid extends Error {}
export async function loadEvidence(
  directory: URL,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<EvidenceState> {
  async function request(file: string) {
    const response = await fetcher(new URL(file, directory), {
      signal,
      credentials: "omit",
      redirect: "error",
    });
    if (response.status === 404 || response.status === 410)
      throw new Missing(file + " is missing.");
    if (!response.ok)
      throw new Missing("The evidence package could not be retrieved.");
    return response;
  }
  function parse<T>(schema: z.ZodType<T>, value: string) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(value);
    } catch {
      throw new Invalid("The evidence package contains invalid JSON.");
    }
    if (
      typeof decoded === "object" &&
      decoded !== null &&
      "schemaVersion" in decoded &&
      decoded.schemaVersion !== 1
    )
      throw new Invalid("This evidence schema version is unsupported.");
    const result = schema.safeParse(decoded);
    if (!result.success)
      throw new Invalid("The evidence package failed schema validation.");
    return result.data;
  }
  try {
    const manifest = parse(
      manifestSchema,
      await (await request("manifest.json")).text(),
    );
    const bytes = await (await request(manifest.files[0].path)).arrayBuffer();
    if (!globalThis.crypto?.subtle)
      throw new Missing(
        "Open the portal over HTTPS or loopback to verify the evidence digest.",
      );
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
    if (hash !== manifest.files[0].sha256)
      throw new Invalid("The evidence digest does not match its manifest.");
    const data = parse(evidenceSchema, new TextDecoder().decode(bytes));
    return { kind: "ready", data, generatedAt: manifest.generatedAt };
  } catch (error) {
    return error instanceof Invalid
      ? { kind: "invalid", reason: error.message }
      : {
          kind: "unavailable",
          reason:
            error instanceof Missing
              ? error.message
              : "The evidence package could not be reached.",
        };
  }
}
export function latestRegression(
  data: Evidence,
  environment: "local" | "github-actions",
  position: "latest" | "latestCompleted" | "latestSuccessful",
) {
  const candidate = data.latest["regression-" + environment]?.[position];
  return data.runs.find(
    (r): r is Regression => r.kind === "regression" && r.id === candidate,
  );
}
