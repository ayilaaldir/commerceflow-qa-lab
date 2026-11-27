import {
  AppWindow,
  Code2,
  Database,
  FileCheck2,
  Workflow,
  FileDown,
  ArrowRight,
  PackageCheck,
} from "lucide-react";
import type { Evidence } from "./evidence";
import { ActionsLink, asset, Empty, PageHeading, Panel, Status } from "./ui";

export function Architecture({ data }: { data?: Evidence }) {
  const hosted =
    data?.runs.filter(
      (r) => r.kind === "job" && r.context.environment === "github-actions",
    ) ?? [];
  const flow = [
    [
      AppWindow,
      "System under test",
      "React storefront, Express REST API and SQLite",
    ],
    [Code2, "Isolated runners", "Playwright, Vitest and k6 OSS"],
    [
      FileCheck2,
      "Evidence pipeline",
      "Validate results, sanitize and hash each snapshot",
    ],
    [
      PackageCheck,
      "Static portal",
      "React views load the reviewed manifest and data",
    ],
  ] as const;
  return (
    <>
      <PageHeading
        title="Architecture and CI/CD"
        description="Trace how a synthetic commerce workflow becomes inspectable quality evidence."
      />
      <Panel
        title="From test target to evidence"
        subtitle="Automation runs against isolated targets. The portal reads static artifacts."
      >
        <ol className="flow" aria-label="Evidence pipeline stages">
          {flow.map(([Icon, name, copy], i) => (
            <li key={name}>
              <Icon size={23} aria-hidden="true" />
              <strong>{name}</strong>
              <span>{copy}</span>
              {i < flow.length - 1 && (
                <ArrowRight
                  className="flow-arrow"
                  size={18}
                  aria-hidden="true"
                />
              )}
            </li>
          ))}
        </ol>
      </Panel>
      <div className="overview-grid">
        <Panel title="System isolation">
          <div className="text-block">
            <Database size={22} aria-hidden="true" />
            <p>
              Test cases provision fresh synthetic SQLite stores. Contention
              tests use two owned API processes on a deliberately shared case
              database. k6 uses its own loopback API and validates teardown.
            </p>
          </div>
        </Panel>
        <Panel title="Evidence protection">
          <div className="text-block">
            <FileCheck2 size={22} aria-hidden="true" />
            <p>
              Allowlisted JSON and derived reports retain provenance and
              outcomes. Raw browser traces, screenshots from runner failures,
              authentication state and databases stay outside the publication
              package.
            </p>
          </div>
        </Panel>
      </div>
      <Panel
        title="Workflow design"
        subtitle="Workflow definitions passed local static validation."
      >
        <div className="coverage-list">
          <div className="coverage-item">
            <strong>
              <Workflow size={17} aria-hidden="true" /> Functional quality
            </strong>
            <span>Main pushes, pull requests and manual runs</span>
            <span>Regression and k6 smoke</span>
          </div>
          <div className="coverage-item">
            <strong>Controlled performance</strong>
            <span>Manual dispatch</span>
            <span>Load, stress, spike or checkout burst</span>
          </div>
          <div className="coverage-item">
            <strong>Seeded defect verification</strong>
            <span>Manual dispatch</span>
            <span>Isolated faulty/corrected pairs</span>
          </div>
        </div>
        <dl className="fact-list horizontal">
          <div>
            <dt>Configuration</dt>
            <dd>Locally validated</dd>
          </div>
          <div>
            <dt>Verification commands</dt>
            <dd>Targeted local checks passed</dd>
          </div>
          <div>
            <dt>Hosted workflows</dt>
            <dd>
              {data
                ? hosted.length
                  ? "Hosted records available"
                  : "No hosted execution records"
                : "Evidence unavailable"}
            </dd>
          </div>
          <div>
            <dt>Portal hosting</dt>
            <dd>Static GitHub Pages build</dd>
          </div>
        </dl>
        {hosted.length ? (
          <ul className="plain-list">
            {hosted.map((job) => (
              <li key={job.id}>
                <ActionsLink run={job} /> ·{" "}
                <Status value={job.status} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Hosted run links and repository URL are unavailable.</Empty>
        )}
      </Panel>
    </>
  );
}
const documents = [
  [
    "System architecture",
    "Application and isolation design",
    "reference/architecture.md",
  ],
  [
    "Automation guide",
    "Test strategy and local reproduction",
    "reference/automation.md",
  ],
  [
    "Business rules",
    "Stock, payment and idempotency contracts",
    "reference/business-rules.md",
  ],
  [
    "Requirement inventory",
    "Canonical business statements and risk",
    "reference/requirements.json",
  ],
  [
    "Test inventory and defect investigations",
    "Reviewed scenario metadata and investigation notes",
    "reference/catalog.json",
  ],
  [
    "OpenAPI specification",
    "Versioned REST endpoint and response definitions",
    "reference/openapi.json",
  ],
  [
    "Performance methodology",
    "Workloads, thresholds, cleanup and limits",
    "reference/performance.md",
  ],
  [
    "CI and evidence guide",
    "Gate configuration, provenance and publication scope",
    "reference/ci-evidence.md",
  ],
  [
    "Third-party notices",
    "License text for bundled browser libraries",
    "reference/third-party-notices.txt",
  ],
] as const;
export function Docs({ ready }: { ready: boolean }) {
  return (
    <>
      <PageHeading
        title="Documentation"
        description="Download the reviewed reference files included in this static build."
      />
      <Panel title="Engineering reference">
        <div className="document-grid">
          {documents.map(([name, summary, path]) => (
            <a className="document" key={name} href={asset(path)} download>
              <FileDown size={20} aria-hidden="true" />
              <div>
                <strong>{name}</strong>
                <span>{summary}</span>
              </div>
              <small>{path.split(".").at(-1)?.toUpperCase()}</small>
            </a>
          ))}
        </div>
      </Panel>
      <Panel
        title="Public evidence package"
        subtitle="Validated schema version, manifest checksum and source provenance."
      >
        {ready ? (
          <div className="document-grid">
            <a
              className="document"
              href={asset("evidence/manifest.json")}
              download
            >
              <FileDown size={20} aria-hidden="true" />
              <strong>Evidence manifest</strong>
              <small>JSON</small>
            </a>
            <a className="document" href={asset("evidence/data.json")} download>
              <FileDown size={20} aria-hidden="true" />
              <strong>Reviewed execution data</strong>
              <small>JSON</small>
            </a>
          </div>
        ) : (
          <Empty>The reviewed evidence package is unavailable.</Empty>
        )}
      </Panel>
    </>
  );
}
