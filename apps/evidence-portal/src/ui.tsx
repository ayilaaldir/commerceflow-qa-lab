import { CircleAlert, CircleCheck, CircleDot, CircleMinus } from "lucide-react";
import type { ReactNode } from "react";
import type { Run } from "./evidence";

export function ActionsLink({ run }: { run: Run }) {
  const actions = run.context.actions;
  if (!actions || !/^[1-9]\d*$/.test(actions.runId)) return null;
  return (
    <a href={"https://github.com/ayilaaldir/commerceflow-qa-lab/actions/runs/" + actions.runId}>
      GitHub Actions run #{actions.runId}
    </a>
  );
}

export const labels: Record<string, string> = {
  passed: "Passed",
  failed: "Failed",
  flaky: "Flaky",
  skipped: "Skipped",
  timedOut: "Timed out",
  timedout: "Timed out",
  interrupted: "Interrupted",
  notExecuted: "Unexecuted",
  incomplete: "Incomplete",
  "threshold-failed": "Threshold failed",
  "execution-error": "Execution error",
  "fully verified within documented scope": "Verified in scope",
  partial: "Partial",
  unverified: "Unverified",
  "fixed and verified": "Fixed and verified",
  "defect detected as expected": "Detected as expected",
  "corrected variant passed": "Corrected variant passed",
};
export const workloads: Record<string, string> = {
  smoke: "Smoke",
  load: "Load",
  stress: "Stress",
  spike: "Spike",
  transactions: "Checkout burst",
  "threshold-probe": "Threshold probe",
};
export function statusLabel(value: string) {
  return labels[value] ?? value;
}
export function Status({ value }: { value: string }) {
  const tone = [
    "passed",
    "fully verified within documented scope",
    "fixed and verified",
    "corrected variant passed",
    "defect detected as expected",
  ].includes(value)
    ? "good"
    : [
          "failed",
          "timedOut",
          "timedout",
          "threshold-failed",
          "execution-error",
        ].includes(value)
      ? "bad"
      : ["flaky", "interrupted", "incomplete", "partial"].includes(value)
        ? "warn"
        : "muted";
  const Icon =
    tone === "good"
      ? CircleCheck
      : tone === "bad"
        ? CircleAlert
        : tone === "warn"
          ? CircleDot
          : CircleMinus;
  return (
    <span className={"status " + tone}>
      <Icon size={14} aria-hidden="true" />
      {statusLabel(value)}
    </span>
  );
}
export function PageHeading({
  kicker,
  title,
  description,
  aside,
}: {
  kicker?: string;
  title: string;
  description: string;
  aside?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {kicker && <p className="kicker">{kicker}</p>}
        <h1 tabIndex={-1}>{title}</h1>
        <p>{description}</p>
      </div>
      {aside}
    </header>
  );
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"panel " + className}>
      <header className="panel-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
export const number = (value: number) =>
  new Intl.NumberFormat("en").format(value);
export const fixed = (value: number, digits = 2) =>
  value.toLocaleString("en", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const date = (s: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(s)) + " UTC";
export function env(run: Run) {
  return run.context.environment === "local" ? "Local" : "GitHub Actions";
}
export function title(run: Run) {
  if (run.kind === "performance" || run.kind === "threshold-probe")
    return workloads[run.scenario] ?? run.scenario;
  if (run.kind === "seeded") return "Seeded-defect verification";
  if (run.kind === "regression") return "Ordinary regression";
  if (run.kind === "investigation") return run.suite.replaceAll("-", " ");
  return run.kind === "job" ? run.mode + " job" : "Execution";
}
export function Sources({ sources }: { sources: Run["sources"] }) {
  return sources.length ? (
    <details className="sources">
      <summary>Source reports and SHA-256</summary>
      <ul>
        {sources.map((s) => (
          <li key={s.reference}>
            <strong>{s.reference.split("/").slice(-2).join("/")}</strong>
            <code>{s.sha256}</code>
          </li>
        ))}
      </ul>
    </details>
  ) : (
    <p className="muted-text">Source reports unavailable.</p>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="empty" role="status">
      {children}
    </p>
  );
}
export function asset(path: string) {
  return new URL(path, new URL(import.meta.env.BASE_URL, window.location.href))
    .href;
}
