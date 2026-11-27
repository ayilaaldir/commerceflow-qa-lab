import { useState } from "react";
import type { Evidence, Regression, Run } from "./evidence";
import { latestRegression } from "./evidence";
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
  statusLabel,
  title,
} from "./ui";
import type { TestMetadata } from "./reference";

export function TestTable({
  run,
  initial,
  metadata,
}: {
  run: Regression;
  initial: string;
  metadata: Map<string, TestMetadata>;
}) {
  const [search, setSearch] = useState(initial),
    [level, setLevel] = useState(""),
    [feature, setFeature] = useState(""),
    [status, setStatus] = useState(""),
    [browser, setBrowser] = useState("");
  const declarations = new Map(run.inventory.map((t) => [t.id, t]));
  const types = [...new Set(run.inventory.map((t) => t.level))].sort();
  const features = [
    ...new Set(
      run.inventory
        .map((t) => metadata.get(t.id)?.feature)
        .filter((t) => t !== undefined),
    ),
  ].sort();
  const statuses = [...new Set(run.instances.map((r) => r.status))].sort();
  const browsers = [
    ...new Set(run.instances.map((r) => r.engine).filter((r) => r !== null)),
  ].sort();
  const query = search.trim().toLowerCase();
  const rows = run.instances.filter((t) => {
    const m = metadata.get(t.id),
      choice = declarations.get(t.id);
    return (
      (!query ||
        [t.id, m?.description, ...(choice?.requirements ?? [])].some((value) =>
          value?.toLowerCase().includes(query),
        )) &&
      (!level || choice?.level === level) &&
      (!feature || m?.feature === feature) &&
      (!status || t.status === status) &&
      (!browser || t.engine === browser)
    );
  });
  return (
    <Panel
      title="Test instances"
      subtitle="Each execution keeps its project, attempts, and linked requirement IDs."
    >
      <div className="filters">
        <label>
          Search cases
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ID, description or requirement"
          />
        </label>
        <label>
          Test type
          <select value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All types</option>
            {types.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Feature
          <select value={feature} onChange={(e) => setFeature(e.target.value)}>
            <option value="">All features</option>
            {features.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Result
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All results</option>
            {statuses.map((v) => (
              <option key={v} value={v}>
                {statusLabel(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Browser
          <select value={browser} onChange={(e) => setBrowser(e.target.value)}>
            <option value="">All browsers and API</option>
            {browsers.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="result-count" aria-live="polite">
        {number(rows.length)} of {number(run.instances.length)} instances
      </p>
      {rows.length ? (
        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Test instances table"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Project</th>
                <th scope="col">Requirements</th>
                <th scope="col">Result</th>
                <th scope="col">Duration</th>
                <th scope="col">Retries</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id + "/" + t.project + "/" + t.repeat}>
                  <th scope="row">
                    <span className="id">{t.id}</span>
                    <span className="cell-detail">
                      {metadata.get(t.id)?.description ??
                        declarations.get(t.id)?.level}
                    </span>
                  </th>
                  <td>
                    {t.project}
                    {t.engine && (
                      <span className="cell-detail">{t.engine}</span>
                    )}
                    {t.repeat > 0 && (
                      <span className="cell-detail">
                        Repetition {t.repeat + 1}
                      </span>
                    )}
                  </td>
                  <td>
                    {(declarations.get(t.id)?.requirements ?? []).map((v) => (
                      <a
                        key={v}
                        className="inline-id"
                        href={"#/requirements?q=" + v}
                      >
                        {v}
                      </a>
                    ))}
                  </td>
                  <td>
                    <Status value={t.status} />
                  </td>
                  <td>
                    {t.attempts.length
                      ? fixed(
                          t.attempts.reduce(
                            (total, a) => total + a.durationMs,
                            0,
                          ) / 1000,
                        ) + " s"
                      : "—"}
                  </td>
                  <td>{t.attempts.filter((a) => a.retry > 0).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No instances match these filters.</Empty>
      )}
    </Panel>
  );
}
function RunOverview({ run }: { run: Run }) {
  return (
    <Panel
      title="Selected execution"
      subtitle={run.id}
      action={<Status value={run.status} />}
    >
      <dl className="fact-list horizontal">
        <div>
          <dt>Started</dt>
          <dd>{date(run.startedAt)}</dd>
        </div>
        <div>
          <dt>Environment</dt>
          <dd>
            {env(run)} · {run.context.platform} {run.context.arch}
          </dd>
        </div>
        <div>
          <dt>Node.js</dt>
          <dd>{run.context.node}</dd>
        </div>
        <div>
          <dt>Commit</dt>
          <dd>
            {run.context.commit ? (
              <code title={run.context.commit}>
                {run.context.commit.slice(0, 12)}
              </code>
            ) : (
              "Unavailable"
            )}
          </dd>
        </div>
        {run.context.actions && (
          <div>
            <dt>Actions run</dt>
            <dd>
              <ActionsLink run={run} /> · attempt{" "}
              {run.context.actions.attempt}
            </dd>
          </div>
        )}
      </dl>
      <Sources sources={run.sources} />
    </Panel>
  );
}
export function Runs({
  data,
  metadata,
  initial,
}: {
  data: Evidence;
  metadata: Map<string, TestMetadata>;
  initial: string;
}) {
  const [environment, setEnvironment] = useState<"local" | "github-actions">(
    "local",
  );
  const [selected, setSelected] = useState("");
  const history = data.runs
    .filter((r) => r.context.environment === environment)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const first = latestRegression(data, environment, "latest");
  const complete = latestRegression(data, environment, "latestCompleted");
  const successful = latestRegression(data, environment, "latestSuccessful");
  const run = history.find((r) => r.id === selected) ?? first ?? history[0];
  function badges(id: string) {
    return [
      id === first?.id ? "Latest regression" : null,
      id === complete?.id ? "Latest completed regression" : null,
      id === successful?.id ? "Latest successful regression" : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return (
    <>
      <PageHeading
        title="Test executions"
        description="Inspect test instances and archived runs by environment. Seeded and threshold probes have separate run categories."
      />
      <Panel
        title="Run history"
        subtitle="The latest completed and latest successful regression are tracked independently."
      >
        <div className="filters">
          <label>
            Environment
            <select
              value={environment}
              onChange={(e) => {
                setEnvironment(e.target.value as typeof environment);
                setSelected("");
              }}
            >
              <option value="local">Local</option>
              <option value="github-actions">GitHub Actions</option>
            </select>
          </label>
          {history.length > 0 && (
            <label className="grow">
              Select execution
              <select
                value={run?.id ?? ""}
                onChange={(e) => setSelected(e.target.value)}
              >
                {history.map((r) => (
                  <option value={r.id} key={r.id}>
                    {title(r)} · {date(r.startedAt)} · {statusLabel(r.status)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {history.length ? (
          <div className="run-history">
            <ul>
              {history.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="run-row"
                    aria-pressed={run?.id === r.id}
                    onClick={() => setSelected(r.id)}
                  >
                    <span>
                      <strong>{title(r)}</strong>
                      <span className="cell-detail">
                        {badges(r.id) || date(r.startedAt)}
                      </span>
                    </span>
                    <Status value={r.status} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <Empty>
            {environment === "github-actions"
              ? "No hosted GitHub Actions evidence is available."
              : "No local runs are available."}
          </Empty>
        )}
      </Panel>
      {run && <RunOverview run={run} />}
      {run?.kind === "regression" && (
        <>
          <TestTable
            key={run.id + initial}
            run={run}
            initial={initial}
            metadata={metadata}
          />
          <Panel
            title="Browser and mobile coverage"
            subtitle="Browser smoke tests reuse scenario IDs across engines. Mobile profiles are emulated."
          >
            {run.browsers.length ? (
              <div className="coverage-list">
                {[...new Set(run.browsers.map((r) => r.project))].map(
                  (project) => {
                    const rows = run.browsers.filter(
                        (r) => r.project === project,
                      ),
                      sample = rows[0];
                    return (
                      <div className="coverage-item" key={project}>
                        <strong>{sample.engine ?? project}</strong>
                        <span>
                          {sample.viewport
                            ? sample.viewport.width +
                              " × " +
                              sample.viewport.height +
                              " emulated"
                            : project}
                        </span>
                        <strong>
                          {rows.filter((r) => r.status === "passed").length} /{" "}
                          {rows.length} passed
                        </strong>
                      </div>
                    );
                  },
                )}
              </div>
            ) : (
              <Empty>
                No browser smoke or mobile evidence is attached to this run.
              </Empty>
            )}
          </Panel>
          <Panel
            title="Accessibility audits"
            subtitle="Automated axe audit results for the selected regression. Incomplete rules still require human review."
          >
            {run.accessibility.length ? (
              <div className="coverage-list">
                {run.accessibility.map((a) => (
                  <div className="coverage-item" key={a.id}>
                    <strong>{a.page.toLowerCase()}</strong>
                    <span>
                      {a.violations.length} violated rules ·{" "}
                      {a.incomplete.length} incomplete
                      {a.incomplete.length
                        ? " (" + a.incomplete.join(", ") + ")"
                        : ""}
                    </span>
                    <Status value={a.status} />
                  </div>
                ))}
              </div>
            ) : (
              <Empty>No accessibility audits are attached to this run.</Empty>
            )}
          </Panel>
        </>
      )}
      {run?.kind === "investigation" && (
        <Panel title="Focused investigation">
          <dl className="fact-list horizontal">
            {Object.entries(run.counts).map(([key, value]) => (
              <div key={key}>
                <dt>{statusLabel(key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {run?.kind === "job" && run.issues.length > 0 && (
        <Panel title="Job diagnostics">
          <ul className="plain-list">
            {run.issues.map((issue, i) => (
              <li key={i}>
                {issue.stage} · {issue.code}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {(run?.kind === "performance" || run?.kind === "threshold-probe") && (
        <a className="inline-link" href="#/performance">
          Inspect the performance laboratory
        </a>
      )}
      {run?.kind === "seeded" && (
        <a className="inline-link" href="#/defects">
          Inspect seeded and corrected assertions
        </a>
      )}
    </>
  );
}
