import { useState } from "react";
import type { Regression } from "./evidence";
import type { OpenApi, TestMetadata } from "./reference";
import {
  asset,
  date,
  Empty,
  env,
  PageHeading,
  Panel,
  Sources,
  Status,
  statusLabel,
} from "./ui";

export function Requirements({
  run,
  initial,
}: {
  run: Regression;
  initial: string;
}) {
  const [risk, setRisk] = useState(""),
    [result, setResult] = useState(""),
    [query, setQuery] = useState(initial);
  const { counts, results } = run.requirements;
  const verification = [...new Set(results.map((r) => r.status))].sort();
  const risks = [...new Set(results.map((r) => r.risk))].sort();
  const rows = results.filter(
    (r) =>
      (!risk || r.risk === risk) &&
      (!result || r.status === result) &&
      (!query ||
        [r.id, r.statement].some((s) =>
          s.toLowerCase().includes(query.toLowerCase().trim()),
        )),
  );
  return (
    <>
      <PageHeading
        title="Requirements coverage"
        description="Trace written requirements to observed tests and compare coverage within the documented scope."
      />
      <div className="metrics">
        {[
          ["Mapped", counts.mapped, counts.total],
          ["With passing evidence", counts.passing, counts.total],
          ["Verified in scope", counts.verified, counts.total],
          ["Critical verified", counts.criticalVerified, counts.critical],
        ].map(([label, value, total]) => (
          <div className="metric panel" key={label}>
            <span className="metric-label">{label}</span>
            <strong className="metric-value">
              {value} / {total}
            </strong>
          </div>
        ))}
      </div>
      <Panel
        title="Traceability matrix"
        subtitle={env(run) + " evidence · " + date(run.startedAt)}
      >
        <div className="filters">
          <label>
            Search requirements
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ID or description"
            />
          </label>
          <label>
            Risk
            <select value={risk} onChange={(e) => setRisk(e.target.value)}>
              <option value="">All risk levels</option>
              {risks.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Verification
            <select value={result} onChange={(e) => setResult(e.target.value)}>
              <option value="">All verification states</option>
              {verification.map((v) => (
                <option key={v} value={v}>
                  {statusLabel(v)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="result-count" aria-live="polite">
          {rows.length} of {results.length} requirements
        </p>
        {rows.length ? (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Requirements table"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Requirement</th>
                  <th scope="col">Risk</th>
                  <th scope="col">Verification</th>
                  <th scope="col">Supporting tests</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      <span className="id">{r.id}</span>
                      <span className="cell-detail">{r.statement}</span>
                    </th>
                    <td>
                      <span className={"risk " + r.risk}>{r.risk}</span>
                    </td>
                    <td>
                      <Status value={r.status} />
                    </td>
                    <td>
                      <details>
                        <summary>
                          {r.passing.length} passing / {r.mapped.length} mapped
                        </summary>
                        {r.mapped.map((t) => (
                          <a
                            className="inline-id"
                            key={t}
                            href={"#/runs?q=" + t}
                          >
                            {t}
                          </a>
                        ))}
                        {r.failing.length > 0 && (
                          <p>Failing cases {r.failing.join(", ")}</p>
                        )}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No requirements match these filters.</Empty>
        )}
        <Sources sources={run.sources} />
      </Panel>
      <Panel title="Scope and limitations">
        <p className="panel-copy">
          The denominator is the documented synthetic requirements inventory.
          Verification covers the mapped scenarios, bounded contention
          schedules, and same-tab recovery. Automated accessibility results are
          presented separately in Test Executions.
        </p>
      </Panel>
    </>
  );
}

const families = [
  {
    name: "Accounts and access",
    prefixes: ["/auth"],
    tests: ["AUTH", "AUTHZ"],
  },
  {
    name: "Catalog and discovery",
    prefixes: ["/products", "/categories"],
    tests: ["CAT"],
  },
  { name: "Cart and discounts", prefixes: ["/cart"], tests: ["CART", "DISC"] },
  {
    name: "Checkout and orders",
    prefixes: ["/checkout", "/orders"],
    tests: ["ORD", "BOUND", "AUTHZ"],
  },
  { name: "Administration", prefixes: ["/admin"], tests: ["ADMIN", "AUTHZ"] },
  { name: "Health", prefixes: ["/health"], tests: [] },
];
export function Api({
  spec,
  run,
  metadata,
}: {
  spec: OpenApi | null;
  run?: Regression;
  metadata: Map<string, TestMetadata>;
}) {
  const [family, setFamily] = useState("");
  const operations = spec
    ? Object.entries(spec.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, operation]) => ({
          path,
          method,
          ...operation,
        })),
      )
    : [];
  const selected = families.find((f) => f.name === family);
  const filtered = operations.filter(
    (o) => !selected || selected.prefixes.some((p) => o.path.startsWith(p)),
  );
  const known = run?.inventory.filter((t) => t.level === "API") ?? [];
  return (
    <>
      <PageHeading
        title="API testing"
        description="Read the versioned OpenAPI contract and inspect related HTTP regression evidence. Requests and examples here are static."
        aside={
          <a className="button" href={asset("reference/openapi.json")} download>
            Download OpenAPI
          </a>
        }
      />
      <Panel
        title="Documented operations"
        subtitle={
          spec
            ? operations.length + " operations under " + spec.servers[0]?.url
            : "The API contract is unavailable."
        }
      >
        <div className="filters">
          <label>
            API area
            <select value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">All API areas</option>
              {families.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          </label>
        </div>
        {filtered.length ? (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="API operation table"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Method & path</th>
                  <th scope="col">Operation</th>
                  <th scope="col">Access</th>
                  <th scope="col">Documented responses</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => (
                  <tr key={o.method + o.path}>
                    <th scope="row">
                      <span className="method">{o.method.toUpperCase()}</span>{" "}
                      <code>{o.path}</code>
                    </th>
                    <td>{o.summary}</td>
                    <td>
                      {o.security.length
                        ? o.path.startsWith("/admin")
                          ? "Administrator session"
                          : o.path === "/checkout"
                            ? "Customer session"
                            : "Session required"
                        : "Public"}
                    </td>
                    <td>{Object.keys(o.responses).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>API operations are unavailable for this selection.</Empty>
        )}
      </Panel>
      <Panel
        title="Related executed test cases"
        subtitle="Related cases are grouped by API area. Coverage reflects targeted response, authorization and business-rule checks."
      >
        {families
          .filter((f) => !selected || f === selected)
          .filter((f) => f.tests.length > 0)
          .map((f) => {
            const tests = known.filter((t) =>
              f.tests.includes(t.id.split("-")[1]),
            );
            return (
              <details className="sources" key={f.name}>
                <summary>
                  {f.name} · {tests.length} related cases
                </summary>
                <ul>
                  {tests.map((t) => (
                    <li key={t.id}>
                      <a href={"#/runs?q=" + t.id}>{t.id}</a>
                      <span>{metadata.get(t.id)?.description}</span>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        {!run && (
          <Empty>No verified regression is available for linking.</Empty>
        )}
      </Panel>
      <Panel
        title="Static response example"
        subtitle="A compact success example for GET /api/health."
      >
        <pre className="sample">
          {JSON.stringify({ status: "ok" }, null, 2)}
        </pre>
        <p className="panel-copy">
          Checkout evidence also covers invalid keys, stock conflicts, declined
          payments, and successful idempotent replay.
        </p>
      </Panel>
    </>
  );
}
