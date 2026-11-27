# Local k6 performance lab

Use the free k6 CLI. This workspace was verified with Grafana's official Windows x64 v2.4.0 release archive. Extract it under .local/k6 or install k6 on PATH. The runner detects the workspace binary first. To install with Windows Package Manager, use the official source and create a new terminal before checking the installed version. [Grafana installation guide](https://grafana.com/docs/k6/latest/set-up/install-k6/) ? [Pinned v2.4.0 release](https://github.com/grafana/k6/releases/tag/v2.4.0)

```powershell
winget install k6 --source winget
k6 version
# For the workspace-local v2.4.0 archive layout
& .local/k6/k6-v2.4.0-windows-amd64/k6.exe version
```

From the repository root with dependencies installed:

```powershell
npm.cmd run build -w apps/api
npm.cmd run test:performance:smoke
npm.cmd run test:performance:load
npm.cmd run test:performance:stress
npm.cmd run test:performance:spike
npm.cmd run test:performance:transactions
npm.cmd run test:performance:threshold
npm.cmd run report:performance
npm.cmd run verify:phase4
```

The threshold command intentionally exits 99. The complete verification command checks for that exit, runs lint, type checks and the compiled API build, then saves a schema-validated batch under artifacts/phase-4. The report command displays and validates the reviewed snapshot by default. Pass a particular portable batch to inspect it. Each run has its own k6-summary.json, run.json and local runner.log. [Reviewed execution data](evidence/phase-4/runs.json)

```powershell
npm.cmd run report:performance -- artifacts/phase-4/<verification-directory>/runs.json
node performance/evidence.mjs generate artifacts/phase-4/selected.json <run-id>
```

Replace the angle-bracket placeholders with actual directory names or IDs. Open the raw JSON locally in VS Code or with Get-Content. Keep private raw diagnostics in the ignored artifacts directory.

## Workloads and settings

| Scenario | Default schedule | Requests per iteration |
| --- | --- | --- |
| Smoke | 1 VU for 5 seconds | List the first product page and verify seeded identity, price, count and pagination. |
| Load | 1 ? 7 over 5 s, 7 ? 15 over 5 s, 15 for 8 s, then 0 over 4 s | List, detail, search and category filter. |
| Stress | 1 ? 10 over 4 s, 10 ? 20 over 4 s, 20 ? 40 over 5 s, 40 for 7 s, then 0 over 4 s | Same read-only catalog mix. |
| Spike | 1 for 4 s, ramp to 25 in 1 s, hold 5 s, return to 1 in 1 s, hold 5 s, then 0 over 2 s | Same catalog mix through the return to one user. |
| Transactions | 12 VUs, one iteration each, 20 s execution cap | Add a notebook, read the owned cart, checkout, replay the exact key and payload. Every fourth buyer declines. |
| Threshold probe | Smoke schedule plus deliberately impossible product p95 < 0 ms | Demonstrates k6 exit 99 with actual traffic and records the failed objective separately. |

Catalog iterations pause 350 ms by default. Set `CF_PERF_VUS` for the selected scenario, `CF_PERF_PAUSE_MS` to 100?2000 for catalog pacing, `CF_PERF_SECONDS` to 3?20 for smoke, or `CF_PERF_STAGE_SCALE` to 1 or 2 for ramps. Supported peaks are capped at 2 smoke, 20 load, 50 stress, 30 spike and 20 transactions. The transaction minimum is four. `CF_PERF_PORT` can select a free dedicated port. Leaving it unset asks Windows to assign an ephemeral port. Ports 4100 and 5173 are excluded.

```powershell
$env:CF_PERF_VUS = '10'
try { npm.cmd run test:performance:load }
finally { Remove-Item Env:CF_PERF_VUS }
```

## Isolation and evidence

The runner exclusively creates a case directory using the existing fixture path guard. A child opens a fresh physical SQLite file, enables foreign keys, seeds the fixed business clock and serves the compiled Express app on 127.0.0.1. The runner validates the child's PID and actual main SQLite filename. Both clients verify the same case-owned listener through its authenticated health check. Redirects, inherited proxy and k6 output settings are excluded by the runner. The k6 CLI runs locally with reporting disabled and uses an explicit empty k6 configuration file. The normal application routes do not implement the case handshake. [k6 usage collection settings](https://grafana.com/docs/k6/latest/set-up/usage-collection/)

Each transaction VU gets an independent synthetic account and session; provisioning happens before measurement. Tokens cross private IPC and the child environment and are absent from the selected evidence. The application receives ordinary cart and checkout requests. Independent SQL checks count buyers, orders, line items, payments and idempotency records, reconcile integer IDR totals and verify the notebook stock delta. Expected 402 responses are checked for PAYMENT_DECLINED and counted separately. The runner disconnects and joins the owned process, closes the read-only verifier, uses the existing allowlisted cleanup and records the before/after development database hash.

Normalized schema version 1 retains run IDs, timestamps, runner and OS details, workload schedules, application build hashes, raw source paths and hashes, aggregates, threshold results and isolation observations. The validator recomputes thresholds and verifies provenance against raw sources when present. Request counter and rates cover measured workload HTTP calls only. k6 also records one script readiness request. Latency is k6 HTTP request duration and excludes the pause, fixture startup and account provisioning. Aggregate durations include the full k6 test window. [k6 custom summaries](https://grafana.com/docs/k6/latest/results-output/end-of-test/custom-summary/)

## Objectives and interpretation

Unexpected HTTP statuses must stay below 1% of requests, business checks must exceed 99%, catalog p95 must stay below 500 ms, and checkout create/replay p95 must stay below 1,000 ms. An expected status may still fail its body check. Exit 99 with a valid summary and successful cleanup identifies a threshold failure. Fixture, runner or SQL verification failures invalidate a workload even when k6 exits zero. A test result and its diagnostics establish the scope of any defect investigation. See the reviewed runs for measured values and provenance. [Reviewed performance results](evidence/phase-4/runs.json)
