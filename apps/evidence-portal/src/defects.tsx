import type { Evidence, Seeded } from "./evidence";
import type { Catalog } from "./reference";
import {
  date,
  Empty,
  env,
  fixed,
  PageHeading,
  Panel,
  Sources,
  Status,
} from "./ui";

function Details({ value }: { value: Catalog["defects"][number] | undefined }) {
  return value ? (
    <dl className="defect-details">
      <div>
        <dt>Expected</dt>
        <dd>{value.expected}</dd>
      </div>
      <div>
        <dt>Observed</dt>
        <dd>{value.actual}</dd>
      </div>
      <div>
        <dt>Root cause</dt>
        <dd>{value.rootCause}</dd>
      </div>
      <div>
        <dt>Correction</dt>
        <dd>{value.correction}</dd>
      </div>
    </dl>
  ) : (
    <Empty>Detailed investigation notes are unavailable.</Empty>
  );
}
export function Defects({
  data,
  catalog,
}: {
  data: Evidence;
  catalog: Catalog | null;
}) {
  const latest = data.runs
    .filter((r): r is Seeded => r.kind === "seeded")
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  const descriptions = new Map(catalog?.defects.map((d) => [d.id, d]) ?? []);
  return (
    <>
      <PageHeading
        title="Defect laboratory"
        description="Genuine accessibility findings and controlled faulty variants, with the linked evidence and regression result."
      />
      <Panel
        title="Genuine accessibility findings"
        subtitle="Observed in ordinary testing and verified after correction."
      >
        {data.genuineDefects.length ? (
          data.genuineDefects.map((d) => {
            const item = descriptions.get(d.id);
            return (
              <article className="defect" key={d.id}>
                <div className="defect-title">
                  <div>
                    <span className="id">{d.id}</span>
                    <h3>{d.title}</h3>
                  </div>
                  <Status value={d.status} />
                </div>
                <div className="defect-links">
                  {item && <span>Severity · {item.severity}</span>}
                  {d.requirements.map((id) => (
                    <a
                      key={id}
                      className="inline-id"
                      href={"#/requirements?q=" + id}
                    >
                      {id}
                    </a>
                  ))}
                  {d.tests.map((id) => (
                    <a key={id} className="inline-id" href={"#/runs?q=" + id}>
                      {id}
                    </a>
                  ))}
                </div>
                <Details value={item} />
                <p className="panel-copy">
                  Observed in {d.affectedAudits.length} audited states. Rules:{" "}
                  {[...new Set(d.affectedAudits.map((a) => a.rule))].join(", ")}
                  .
                </p>
                <Sources sources={[d.source]} />
              </article>
            );
          })
        ) : (
          <Empty>No genuine defect evidence is available.</Empty>
        )}
      </Panel>
      <Panel
        title="Intentionally seeded defects"
        subtitle={
          latest
            ? env(latest) + " · " + date(latest.startedAt)
            : "No verified fault-injection run is available."
        }
      >
        {latest?.detections.map((d) => {
          const item = descriptions.get(d.id);
          return (
            <article className="defect" key={d.id}>
              <div className="defect-title">
                <div>
                  <span className="id">{d.id}</span>
                  <h3>{item?.title ?? d.id}</h3>
                </div>
                <span className="marker">Seeded</span>
              </div>
              <div className="defect-links">
                {item && <span>Severity · {item.severity}</span>}
                {d.requirements.map((id) => (
                  <a
                    key={id}
                    className="inline-id"
                    href={"#/requirements?q=" + id}
                  >
                    {id}
                  </a>
                ))}
                <a className="inline-id" href={"#/runs?q=" + d.test}>
                  {d.test}
                </a>
              </div>
              <div className="variant-grid">
                {d.variants.map((v) => (
                  <section key={v.id}>
                    <h4>
                      {v.mode === "faulty"
                        ? "Faulty variant"
                        : "Corrected variant"}
                    </h4>
                    <Status value={v.status} />
                    <p>
                      {v.observation
                        ? "Expected " +
                          fixed(v.observation.expected, 0) +
                          " · Observed " +
                          fixed(v.observation.actual, 0)
                        : "Assertion values unavailable"}
                    </p>
                    <span className="muted-text">
                      {v.observation?.metric.replaceAll("-", " ")} · Exit{" "}
                      {v.exitCode ?? "unavailable"}
                    </span>
                  </section>
                ))}
              </div>
              <Details value={item} />
            </article>
          );
        })}
        {latest && <Sources sources={latest.sources} />}
      </Panel>
    </>
  );
}
