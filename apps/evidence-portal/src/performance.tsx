import { useState } from "react";
import type { Evidence, Performance } from "./evidence";
import {
  ActionsLink,
  date,
  Empty,
  env,
  fixed,
  number,
  PageHeading,
  Panel,
  Sources,
  Status,
  workloads,
} from "./ui";
const scenarios = ["smoke", "load", "stress", "spike", "transactions"];
function Bars({
  title,
  rows,
  pick,
  unit,
}: {
  title: string;
  rows: Performance[];
  pick: (m: NonNullable<Performance["metrics"]>) => number;
  unit: string;
}) {
  const values = rows.flatMap((row) =>
    row.metrics
      ? [{ name: workloads[row.scenario], metric: pick(row.metrics) }]
      : [],
  );
  const max = Math.max(1, ...values.map((row) => row.metric));
  return (
    <Panel
      title={title}
      subtitle="Latest available aggregate in the selected environment."
    >
      {values.length ? (
        <ul className="bar-chart" aria-label={title}>
          {values.map((row) => (
            <li key={row.name}>
              <div>
                <strong>{row.name}</strong>
                <span>
                  {fixed(row.metric)} {unit}
                </span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <i style={{ width: (row.metric / max) * 100 + "%" }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>There are no measured values for this chart.</Empty>
      )}
    </Panel>
  );
}
function Measurement({ run }: { run: Performance }) {
  const m = run.metrics;
  const schedule = run.workload.schedule;
  const profile =
    schedule.executor === "ramping-vus"
      ? schedule.stages
          .map((stage) => stage.duration + " to " + stage.target)
          .join(" · ")
      : schedule.executor === "per-vu-iterations"
        ? schedule.iterations +
          " iteration per VU · " +
          schedule.maxDuration +
          " cap"
        : schedule.duration + " fixed duration";
  return (
    <Panel
      title={workloads[run.scenario] || run.scenario}
      subtitle={env(run) + " · " + date(run.startedAt)}
      action={<Status value={run.status} />}
    >
      <dl className="fact-list horizontal">
        <div>
          <dt>Peak VUs</dt>
          <dd>{run.workload.peakVus}</dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>{m ? fixed(m.durationMs / 1000) + " s" : "—"}</dd>
        </div>
        <div>
          <dt>Requests</dt>
          <dd>{m ? number(m.requests) : "—"}</dd>
        </div>
        <div>
          <dt>Throughput</dt>
          <dd>{m ? fixed(m.requestsPerSecond) + " req/s" : "—"}</dd>
        </div>
        <div>
          <dt>Unexpected errors</dt>
          <dd>{m ? fixed(m.unexpectedErrorRate * 100, 1) + "%" : "—"}</dd>
        </div>
        <div>
          <dt>Business checks</dt>
          <dd>{m ? fixed(m.businessCheckRate * 100, 1) + "%" : "—"}</dd>
        </div>
        <div>
          <dt>k6</dt>
          <dd>
            {run.tools?.find((t) => t.name === "k6")?.version ?? "Unavailable"}
          </dd>
        </div>
        <div>
          <dt>Exit code</dt>
          <dd>{run.exitCode ?? "Unavailable"}</dd>
        </div>
      </dl>
      <p className="panel-copy">
        <strong>Schedule</strong> · {profile}
      </p>
      {run.context.actions && <ActionsLink run={run} />}
      {m ? (
        <>
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Latency percentiles table"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Scope</th>
                  <th scope="col">Average</th>
                  <th scope="col">Median</th>
                  <th scope="col">p90</th>
                  <th scope="col">p95</th>
                  <th scope="col">p99</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["All workload requests", m.latencyMs],
                  [
                    m.endpointScope === "catalog"
                      ? "Catalog endpoints"
                      : "Checkout create and replay",
                    m.endpointLatencyMs,
                  ],
                ].map(([scope, row]) => (
                  <tr key={String(scope)}>
                    <th scope="row">{String(scope)}</th>
                    {(["avg", "med", "p(90)", "p(95)", "p(99)"] as const).map(
                      (key) => (
                        <td key={key}>
                          {typeof row !== "string"
                            ? fixed(row[key]) + " ms"
                            : "—"}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="thresholds" aria-label="Threshold outcomes">
            {m.thresholds.map((t) => (
              <li key={t.metric + t.expression}>
                <Status value={t.passed ? "passed" : "failed"} />
                <code>{t.expression}</code>
                <span>
                  {t.metric.replace("commerce_", "").replaceAll("_", " ")}
                </span>
              </li>
            ))}
          </ul>
          {m.expectedDeclineResponses > 0 && (
            <p className="panel-copy">
              {m.expectedDeclineResponses} expected decline responses were
              validated separately.
            </p>
          )}
        </>
      ) : (
        <Empty>Runner measurements are unavailable for this result.</Empty>
      )}
      <Sources sources={run.sources} />
    </Panel>
  );
}
export function PerformanceView({ data }: { data: Evidence }) {
  const [scenario, setScenario] = useState("load"),
    [environment, setEnvironment] = useState("local");
  const runs = data.runs
    .filter(
      (r): r is Performance =>
        r.kind === "performance" && r.context.environment === environment,
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const latest = scenarios.flatMap((v) => {
    const row = runs.find((r) => r.scenario === v);
    return row ? [row] : [];
  });
  const selected = latest.find((r) => r.scenario === scenario);
  const catalog = latest.filter((r) => r.scenario !== "transactions");
  const probes = data.runs.filter(
    (r): r is Performance =>
      r.kind === "threshold-probe" && r.context.environment === environment,
  );
  return (
    <>
      <PageHeading
        title="Performance laboratory"
        description="Compare measured k6 workload aggregates from isolated, loopback-only environments."
      />
      <div className="panel filters standalone">
        <label>
          Execution environment
          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          >
            <option value="local">Local</option>
            <option value="github-actions">GitHub Actions</option>
          </select>
        </label>
        <label>
          Workload
          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
          >
            {scenarios.map((v) => (
              <option key={v} value={v}>
                {workloads[v]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="overview-grid">
        <Bars
          title="Catalog throughput"
          rows={catalog}
          pick={(m) => m.requestsPerSecond}
          unit="req/s"
        />
        <Bars
          title="Catalog p95 latency"
          rows={catalog}
          pick={(m) => m.latencyMs["p(95)"]}
          unit="ms"
        />
      </div>
      {selected ? (
        <Measurement run={selected} />
      ) : (
        <Empty>
          No measured run is available for this workload and environment.
        </Empty>
      )}
      <Panel title="Interpreting these results">
        <p className="panel-copy">
          The checkout rate comes from a short burst. Spike aggregates combine
          high and recovery periods. Smoke and ramp workloads use different
          request mixes. These loopback measurements establish behavior under
          the tested schedules and provide no production capacity estimate or
          SLA.
        </p>
      </Panel>
      <Panel
        title="Deliberate threshold probe"
        subtitle="This controlled failure checks k6 exit behavior and is separate from ordinary workload totals."
      >
        {probes.length ? (
          probes.map((r) => (
            <div key={r.id} className="probe">
              <Status value={r.status} />
              <span>
                Exit {r.exitCode ?? "unavailable"} ·{" "}
                {r.metrics?.thresholds
                  .filter((t) => !t.passed)
                  .map((t) => t.expression)
                  .join(", ") || "No failed threshold available"}
              </span>
              <Sources sources={r.sources} />
            </div>
          ))
        ) : (
          <Empty>
            No deliberate threshold probe was recorded for this environment.
          </Empty>
        )}
      </Panel>
    </>
  );
}
