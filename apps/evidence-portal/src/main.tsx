import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  BookOpen,
  Braces,
  Bug,
  ClipboardCheck,
  FlaskConical,
  Layers3,
  LayoutDashboard,
  ListChecks,
  Menu,
  Network,
  X,
} from "lucide-react";
import type { EvidenceState } from "./evidence";
import { loadEvidence, latestRegression } from "./evidence";
import type { Catalog, OpenApi } from "./reference";
import { loadReference } from "./reference";
import { Overview } from "./overview";
import { Runs } from "./runs";
import { Api, Requirements } from "./coverage";
import { PerformanceView } from "./performance";
import { Defects } from "./defects";
import { Architecture, Docs } from "./architecture";
import { asset, Empty, PageHeading, Panel } from "./ui";
import "./styles.css";

const sections = [
  ["overview", "Overview", LayoutDashboard],
  ["runs", "Test Executions", ListChecks],
  ["requirements", "Requirements Coverage", ClipboardCheck],
  ["api", "API Testing", Braces],
  ["performance", "Performance", Activity],
  ["defects", "Defect Laboratory", Bug],
  ["architecture", "Architecture and CI/CD", Network],
  ["docs", "Documentation", BookOpen],
] as const;
function route() {
  const [key, params] = location.hash.replace(/^#\/?/, "").split("?");
  return {
    section: sections.find((s) => s[0] === key) ?? sections[0],
    query: new URLSearchParams(params).get("q") ?? "",
  };
}

function App() {
  const [{ section, query }, setRoute] = useState(route);
  const [menu, setMenu] = useState(false);
  const [state, setState] = useState<EvidenceState>({ kind: "loading" });
  const [metadata, setMetadata] = useState<Catalog | null>(null);
  const [spec, setSpec] = useState<OpenApi | null>(null);
  const [reload, setReload] = useState(0);
  const previous = useRef(location.hash);
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    function change() {
      setRoute(route());
      setMenu(false);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    document.title = section[1] + " · CommerceFlow QA Lab";
    if (previous.current !== location.hash) {
      previous.current = location.hash;
      window.scrollTo(0, 0);
      const id = requestAnimationFrame(() =>
        content.current?.querySelector("h1")?.focus({ preventScroll: true }),
      );
      return () => cancelAnimationFrame(id);
    }
  }, [section, query]);
  useEffect(() => {
    const controller = new AbortController();
    void loadEvidence(
      new URL(asset("evidence/")),
      fetch,
      controller.signal,
    ).then((value) => {
      if (!controller.signal.aborted) setState(value);
    });
    void loadReference(new URL(asset("reference/")), controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) {
          setMetadata(value.metadata);
          setSpec(value.spec);
        }
      },
    );
    return () => controller.abort();
  }, [reload]);
  const data = state.kind === "ready" ? state.data : undefined;
  const hosted = data?.runs.some(
    (r) => r.context.environment === "github-actions",
  );
  const local = data?.runs.some((r) => r.context.environment === "local");
  const verified =
    data &&
    (latestRegression(data, "local", "latestSuccessful") ??
      latestRegression(data, "github-actions", "latestSuccessful"));
  const tests = new Map(metadata?.tests.map((test) => [test.id, test]) ?? []);
  const title = section[1],
    key = section[0];
  let page;
  if (key === "architecture") page = <Architecture data={data} />;
  else if (key === "docs") page = <Docs ready={state.kind === "ready"} />;
  else if (key === "api")
    page = <Api spec={spec} run={verified} metadata={tests} />;
  else if (state.kind !== "ready") {
    page = (
      <>
        <PageHeading
          title={title}
          description="Reviewed software quality evidence from an independent synthetic commerce lab."
        />
        <Panel
          title={
            state.kind === "loading"
              ? "Loading evidence"
              : state.kind === "invalid"
                ? "Evidence validation failed"
                : "Evidence unavailable"
          }
        >
          <Empty>
            {state.kind === "loading"
              ? "Reading and verifying the evidence package…"
              : state.reason}
          </Empty>
          {state.kind !== "loading" && (
            <button
              className="button retry"
              type="button"
              onClick={() => {
                setState({ kind: "loading" });
                setReload((n) => n + 1);
              }}
            >
              Retry evidence load
            </button>
          )}
        </Panel>
      </>
    );
  } else if (key === "overview")
    page = <Overview data={state.data} generatedAt={state.generatedAt} />;
  else if (key === "runs")
    page = (
      <Runs key={query} data={state.data} initial={query} metadata={tests} />
    );
  else if (key === "requirements")
    page = verified ? (
      <Requirements key={query} run={verified} initial={query} />
    ) : (
      <>
        <PageHeading
          title={title}
          description="Evidence-backed traceability for the written requirements."
        />
        <Empty>No verified requirement run is available.</Empty>
      </>
    );
  else if (key === "performance") page = <PerformanceView data={state.data} />;
  else page = <Defects data={state.data} catalog={metadata} />;

  return (
    <div className="app">
      <a
        href="#main-content"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          content.current?.focus();
        }}
      >
        Skip to main content
      </a>
      <aside className={"sidebar" + (menu ? " open" : "")}>
        <a className="brand" href="#/overview" onClick={() => setMenu(false)}>
          <span>
            <Layers3 size={23} aria-hidden="true" />
          </span>
          <div>
            <strong>CommerceFlow</strong>
            <small>QA EVIDENCE PORTAL</small>
          </div>
        </a>
        <nav id="primary-navigation" aria-label="Main navigation">
          <p>EVIDENCE WORKSPACE</p>
          {sections.map(([id, label, Icon]) => (
            <a
              key={id}
              href={"#/" + id}
              aria-current={key === id ? "page" : undefined}
              onClick={() => setMenu(false)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <FlaskConical size={17} aria-hidden="true" />
          <span>
            Independent QA lab
            <br />
            <small>Synthetic commerce system</small>
          </span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            <button
              type="button"
              className="menu-toggle"
              aria-expanded={menu}
              aria-controls="primary-navigation"
              aria-label={menu ? "Close navigation" : "Open navigation"}
              onClick={() => setMenu((v) => !v)}
            >
              {menu ? <X size={21} /> : <Menu size={21} />}
            </button>
            <span className="crumb-root">QA Lab</span>
            <span className="crumb-divider" aria-hidden="true">
              /
            </span>
            <strong>{title}</strong>
          </div>
          <span className="environment">
            <span aria-hidden="true" />
            {hosted
              ? "Hosted evidence available"
              : local
                ? "Local evidence"
                : state.kind === "loading"
                  ? "Verifying evidence"
                  : "Evidence unavailable"}
          </span>
        </header>
        <main id="main-content" ref={content} tabIndex={-1} className="main">
          {page}
        </main>
        <footer className="footer">
          <span>CommerceFlow QA Lab</span>
          <a href="#/docs">Evidence and documentation</a>
        </footer>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
