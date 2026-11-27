# CI and evidence

Three Ubuntu 24.04 workflows use pinned actions, Node 26.13.0 and locked npm packages. Each job has read-only repository access, a time limit and a concurrency group. Checkout leaves credentials out of Git configuration. The k6 job installs the official OSS 2.4.0 Linux x64 archive after verifying its pinned SHA-256. [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) ? [Playwright CI setup](https://playwright.dev/docs/ci)

| Workflow | Trigger | Gate |
| --- | --- | --- |
| [Functional](../.github/workflows/functional.yml) | Main push, PR to main, manual | Browser dependencies, lint, types, builds, evidence tests, metadata discovery, Vitest, ordinary Playwright, advanced Playwright, critical requirement traceability and one isolated k6 smoke. |
| [Performance](../.github/workflows/performance.yml) | Manual, one workload selection | Compiled API and one of load, stress, spike or checkout burst. The launcher ignores inherited performance overrides and uses bounded local defaults. |
| [Seeded](../.github/workflows/seeded.yml) | Manual | Builds the application and checks each existing faulty/corrected pair. Environment errors and unrelated assertion failures fail the gate. |

The advanced projects include selected smoke on three engines, mobile, accessibility and SQL-backed concurrency. The Chromium smoke cases intentionally overlap the primary Chromium regression so their engine-specific instances can be compared. One run of each whole suite is sufficient. The ledger records started steps, exit codes and isolation. An exit 99 from k6 fails the corresponding ordinary gate. The separate historical threshold probe and seeded detections retain their own classifications.

```mermaid
flowchart LR
  A[Push, pull request, or dispatch] --> B[Read-only bounded job]
  B --> C[Existing runners and case databases]
  C --> D[Raw local reports and gate ledger]
  D --> E[Validate sources and allowlist fields]
  H[Reviewed Phase 2 through 4 snapshots] --> E
  E --> F[Versioned public data and manifest]
  E --> G[Sanitized job diagnostics]
  F --> I[Future static React portal]
```

## Report handling

Evidence collection runs after failed steps when the checkout and runner remain accessible. A missing or invalid required report blocks a passing gate. Incomplete jobs record which preparation or execution step was unavailable. The generator can retain valid earlier reports from a failed job. Checkout failure or runner loss can prevent collection entirely. The job log reports gate steps and exit codes. Raw runner logs stay in the job workspace.

The seven-day Actions uploads include the validated package and derived Playwright HTML, JSON and JUnit summaries, Vitest results, k6 summaries, requirements data and job diagnostics as available. Runner-native browser HTML, traces, videos, screenshots, session data and databases remain outside the upload paths. The derived reports retain safe case IDs, browser projects, retry counts, durations and statuses. They omit assertion payloads, raw error messages, HTML attachments, account details and local absolute paths. [Reviewed regression results](evidence/phase-3/executions.json)

The data package has exactly two files. `data.json` contains a project summary, run history, regression results, requirement verification, browser and mobile coverage, accessibility audits, performance runs and two defect classifications. `manifest.json` specifies schema version 1 and the data digest. It gives an importer a stable validation entry point. The history has separate latest, latest-completed and latest-successful pointers by run kind and environment. The regression denominator counts unique logical IDs independently from project and repeat instances. Source references with hashes identify the original reports. The public package does not link workspace-local artifact paths as downloadable files. [Reviewed seed package](evidence/phase-5/data.json) ? [Manifest](evidence/phase-5/manifest.json)

## Local commands

Install actionlint or extract its Windows binary under `.local/actionlint`. From the repository root:

```powershell
npm.cmd run verify:phase5
npm.cmd run test:evidence
npm.cmd run evidence:generate -- artifacts/phase-5/my-review
npm.cmd run evidence:validate -- artifacts/phase-5/my-review
npm.cmd run evidence:review -- artifacts/phase-5/my-review
```

Use a fresh output directory. The targeted gate checks the workflows with actionlint, lints and type-checks the project, exercises the evidence tests and regenerates a local package from the reviewed inputs. To reproduce a job locally, install its existing browser or k6 dependency first, run `npm.cmd run ci:functional`, `npm.cmd run ci:performance` or `npm.cmd run ci:seeded`, then use `npm.cmd run evidence:generate -- --local <mode> <fresh-output>`. The performance wrapper reads `CF_CI_WORKLOAD`, defaults to load and validates the name against the four approved workload choices. PowerShell uses npm.cmd; Ubuntu uses npm. [actionlint releases](https://github.com/rhysd/actionlint/releases)

## Publication contract

The static portal reads the versioned package from a relative path, verifies the manifest digest and distinguishes unavailable, failed and incomplete states. Durable reviewed snapshots live with the repository. Temporary run artifacts provide short-term diagnostics. A future trusted main-branch publication workflow should validate and copy only the chosen manifest and data into the React build, use a build job with `contents: read`, and grant `pages: write` and `id-token: write` only to the deployment job in the protected Pages environment. Pull requests run read-only CI and supply no deployment inputs or credentials. Release review should confirm retention, artifact allowances and public-repository terms before authorization. The intended design uses standard public-repository runners and GitHub Free public Pages. Static files need no hosted API or database. [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) ? [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
