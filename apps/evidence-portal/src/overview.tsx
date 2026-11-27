import {
  Activity,
  AppWindow,
  ClipboardCheck,
  FlaskConical,
  Layers3,
  ListChecks,
  ScanLine,
} from "lucide-react";
import type { Evidence, Regression } from "./evidence";
import { latestRegression } from "./evidence";
import {
  ActionsLink,
  asset,
  date,
  Empty,
  env,
  number,
  PageHeading,
  Panel,
  Status,
} from "./ui";

function Outcomes({ run }: { run: Regression }) {
  const { outcomes, declaredInstances } = run.totals;
  const groups = [
    ["Passed", outcomes.passed, "pass"],
    ["Failed", outcomes.failed + outcomes.timedOut, "fail"],
    ["Skipped", outcomes.skipped, "skip"],
    ["Flaky", outcomes.flaky, "flaky"],
    ["Interrupted", outcomes.interrupted, "fail"],
    ["Unexecuted", outcomes.notExecuted, "skip"],
  ] as const;
  const pass = declaredInstances
    ? Math.round((outcomes.passed / declaredInstances) * 100)
    : 0;
  let edge = 0;
  const stops = groups
    .filter(([, value]) => value > 0)
    .map(([, value, tone]) => {
      const start = edge;
      edge += (value / declaredInstances) * 100;
      return "var(--" + tone + ") " + start + "% " + edge + "%";
    });
  return (
    <div className="breakdown">
      <div
        className="ring"
        style={{
          background: stops.length
            ? "conic-gradient(" + stops.join(",") + ")"
            : undefined,
        }}
        aria-hidden="true"
      >
        <div>
          <strong>{pass}%</strong>
          <span>pass rate</span>
        </div>
      </div>
      <ul className="outcomes" aria-label="Ordinary execution outcomes">
        {groups
          .filter(
            ([name, value]) =>
              value > 0 ||
              ["Passed", "Failed", "Skipped", "Flaky"].includes(name),
          )
          .map(([name, value, tone]) => (
            <li key={name}>
              <span>
                <i className={tone} />
                {name}
              </span>
              <strong>{number(value)}</strong>
            </li>
          ))}
      </ul>
    </div>
  );
}

export function Overview({
  data,
  generatedAt,
}: {
  data: Evidence;
  generatedAt: string;
}) {
  const hostedBaseline = latestRegression(data, "github-actions", "latestSuccessful");
  const baseline = hostedBaseline ?? latestRegression(data, "local", "latestSuccessful");
  const recent = [
    latestRegression(data, "local", "latest"),
    latestRegression(data, "github-actions", "latest"),
  ]
    .filter((r) => r !== undefined)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const hosted = data.runs.some(
    (r) => r.context.environment === "github-actions",
  );
  const performance = new Set(
    data.runs
      .filter((r) => r.kind === "performance" && r.status === "passed")
      .map((r) => (r.kind === "performance" ? r.scenario : "")),
  ).size;
  const seeded = new Set(
    data.runs.flatMap((r) =>
      r.kind === "seeded"
        ? r.detections
            .filter(
              (d) =>
                d.variants.some(
                  (v) =>
                    v.mode === "faulty" &&
                    v.status === "defect detected as expected",
                ) &&
                d.variants.some(
                  (v) =>
                    v.mode === "corrected" &&
                    v.status === "corrected variant passed",
                ),
            )
            .map((d) => d.id)
        : [],
    ),
  ).size;
  const access = baseline?.accessibility.filter(
    (a) => a.status === "passed",
  ).length;
  const browserRows =
    baseline?.browsers.filter((r) => r.project.startsWith("smoke-")) ?? [];
  const engines = [
    ...new Set(browserRows.map((r) => r.project.replace("smoke-", ""))),
  ];
  const c = baseline?.requirements.counts;
  const metrics =
    baseline && c
      ? [
          {
            label: "Regression cases",
            value: number(baseline.totals.uniqueExecuted),
            detail: "Distinct cases executed",
            icon: Layers3,
            tone: "blue",
          },
          {
            label: "Execution instances",
            value: number(baseline.totals.executedInstances),
            detail:
              number(baseline.totals.outcomes.passed) +
              " passed in the baseline",
            icon: ListChecks,
            tone: "teal",
          },
          {
            label: "Requirements verified",
            value: c.verified + " / " + c.total,
            detail: "Within documented scope",
            icon: ClipboardCheck,
            tone: "purple",
          },
          {
            label: "Critical verified",
            value: c.criticalVerified + " / " + c.critical,
            detail: "Critical requirements",
            icon: ScanLine,
            tone: "amber",
          },
        ]
      : [];
  return (
    <>
      <PageHeading
        kicker="EVIDENCE OVERVIEW"
        title="Quality evidence at a glance"
        description="Inspect the tests, requirements and performance results for a fictional e-commerce system."
        aside={
          <div className="snapshot-date">
            <span>Reviewed snapshot</span>
            <strong>{date(generatedAt)}</strong>
          </div>
        }
      />
      {baseline && (
        <div className="baseline-line">
          <Status value={baseline.status} />
          <strong>{env(baseline)} regression baseline</strong>
          <span>{date(baseline.startedAt)}</span>
          <a href="#/runs">Explore executions</a>
        </div>
      )}
      {!baseline && (
        <Empty>No successful regression baseline is available.</Empty>
      )}
      <div className="metrics">
        {metrics.map(({ label, value, detail, icon: Icon, tone }) => (
          <div className="metric panel" key={label}>
            <div className="metric-label">
              <span className={"metric-icon " + tone}>
                <Icon size={19} aria-hidden="true" />
              </span>
              <span>{label}</span>
            </div>
            <strong className="metric-value">{value}</strong>
            <span className="metric-detail">{detail}</span>
          </div>
        ))}
      </div>
      <div className="overview-grid">
        <Panel
          title="Execution breakdown"
          subtitle="Ordinary results from the selected successful baseline."
          action={<a href="#/runs">View tests</a>}
        >
          {baseline ? (
            <Outcomes run={baseline} />
          ) : (
            <Empty>No ordinary execution totals available.</Empty>
          )}
        </Panel>
        <Panel
          title="Verification signals"
          subtitle="Results retained in the reviewed evidence."
          className="signals"
        >
          <a href="#/runs">
            <AppWindow size={19} />
            <span>
              Browser smoke
              <span className="muted-text">
                {engines
                  .map((e) =>
                    e === "webkit" ? "WebKit" : e[0].toUpperCase() + e.slice(1),
                  )
                  .join(" · ") || "Unavailable"}
              </span>
            </span>
            <strong>{engines.length || "—"}</strong>
          </a>
          <a href="#/runs">
            <ScanLine size={19} />
            <span>Accessibility audits</span>
            <strong>
              {baseline ? access + " / " + baseline.accessibility.length : "—"}
            </strong>
          </a>
          <a href="#/performance">
            <Activity size={19} />
            <span>Passing k6 workload types</span>
            <strong>{performance}</strong>
          </a>
          <a href="#/defects">
            <FlaskConical size={19} />
            <span>Seeded defects detected and corrected</span>
            <strong>{seeded}</strong>
          </a>
        </Panel>
      </div>
      <div className="overview-grid bottom-grid">
        <Panel
          title="System under test"
          subtitle="Reviewed screenshot of the synthetic CommerceFlow storefront."
        >
          <img
            className="storefront"
            src={asset("reference/storefront.png")}
            alt="CommerceFlow storefront with its product catalog, search and cart navigation"
          />
          <p className="panel-copy">
            Authentication, product discovery, cart updates, discounts,
            checkout, order history and inventory management.
          </p>
        </Panel>
        <Panel title="Provenance & scope">
          <dl className="fact-list">
            <div>
              <dt>Latest regression</dt>
              <dd>
                {recent ? (
                  <>
                    {env(recent)} · <Status value={recent.status} />
                  </>
                ) : (
                  "Unavailable"
                )}
              </dd>
            </div>
            <div>
              <dt>Hosted CI</dt>
              <dd>
                {hostedBaseline ? (
                  <ActionsLink run={hostedBaseline} />
                ) : hosted ? "Hosted records available" : "No hosted execution records"}
              </dd>
            </div>
            <div>
              <dt>Portal</dt>
              <dd>Static evidence site</dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd>Independent portfolio · Synthetic data</dd>
            </div>
          </dl>
          <a className="panel-copy" href="#/architecture">
            Inspect the verification pipeline
          </a>
        </Panel>
      </div>
    </>
  );
}
