# Advanced quality engineering

Run from the workspace root in PowerShell. The full gate installs no dependencies and starts its own servers. On a fresh checkout install the locked packages and Playwright's matching binaries first.

```powershell
npm.cmd ci --cache .npm-cache
npm.cmd run test:install:phase3
npm.cmd run build
npm.cmd run test:concurrency
npm.cmd run test:recovery
npm.cmd run test:boundary
npm.cmd run test:cross-browser
npm.cmd run test:mobile
npm.cmd run test:accessibility
npm.cmd run test:defects
npm.cmd run test:metadata
npm.cmd run verify:phase3
npm.cmd run test:traceability
```

## Which database each process opens

Ordinary API and UI attempts use their original dedicated store. A contention attempt creates exactly one new physical file in an exclusively created case directory. The parent enables foreign keys, seeds, closes its writer and starts two independent Node processes. Each derives the filename from the validated case directory, rejects linked or unexpected files, opens SQLite with foreign keys and a five-second busy timeout, then reports its PID, ephemeral port and actual main database path over IPC. The parent compares both paths and identities and polls each loopback health endpoint. It creates independent authenticated HTTP contexts and opens a separate query-only connection. Teardown disconnects and joins both children, closes each context and removes only the owned files. Failed barriers time out. A count mismatch, bad path, failed startup, bad health response or failed teardown fails the test. [Fixture](../tests/concurrency/fixture.ts) · [Listener](../tests/concurrency/listener.ts) · [Path guard](../tests/fixtures/paths.ts)

The fixture arms both HTTP listeners through private IPC. Requests arrive and wait **before dispatch to Express**. The parent releases them after every expected arrival. Either SQLite connection can obtain the write lock first. This arrangement establishes overlapping HTTP requests without assuming thread timing, winning buyer or overlap inside SQLite's single-writer critical section. All assertions run against the actual store after both responses. [Transactions](../apps/api/src/db.ts) · [SQLite transaction reference](https://www.sqlite.org/lang_transaction.html)

```mermaid
sequenceDiagram
  participant A as Customer A
  participant P as API process A
  participant D as Shared case SQLite
  participant Q as API process B
  participant B as Customer B
  A->>P: Checkout one unit
  B->>Q: Checkout one unit
  Note over P,Q: Parent observes both arrivals and releases both listeners
  P->>D: BEGIN IMMEDIATE, read 1, settle and commit
  D-->>P: One order, inventory 0
  P-->>A: 201 with receipt
  Q->>D: Acquire write lock, read 0, roll back
  Q-->>B: 409 STOCK_LOW
  Note over A,B: Example schedule. Either customer can win.
```

The demand test asks for six units when four exist. The overlapping-lines test gives each buyer a private SKU plus the same scarce notebook. Losing the notebook must leave the private SKU untouched. Admin PATCH is an absolute replacement. Two valid replacements can both succeed and the final stock can equal either value. Replacing stock with zero during checkout allows a sale committed before the edit, or a rejected sale after it. A negative edit returns 400. These checks compare orders, paid lines, stock and settlements against allowed serial outcomes. An absolute edit can overwrite a previous admin's intent. The contract provides no version precondition. [Contention cases](../tests/concurrency/contention.spec.ts) · [SQL checks](../tests/database/invariants.sql)

## Recovering an uncertain checkout

```mermaid
sequenceDiagram
  participant C as Browser tab
  participant N as Playwright route
  participant A as API
  participant D as Case SQLite
  C->>N: POST saved key and body
  N->>A: Forward once
  A->>D: Commit sale, payment, key and stock
  A-->>N: 201 and order ID
  N--xC: Discard upstream response
  Note over C,D: Alert visible and query-only reader finds committed order
  C->>C: Reload same tab and recover pending intent
  C->>A: Retry original key and body
  A->>D: Resolve existing payment and order
  A-->>C: 200 and original receipt
  C->>A: Read history and empty cart
```

The pre-send control aborts without forwarding. It observes zero orders and unchanged stock before retry, then 201. The duplicate-in-flight test uses two sessions belonging to one buyer, sends the same key and body through the two API processes and reconciles both receipts. Existing regression tests retain mismatched-body 409 coverage. A settled decline is replayable. A stock rejection rolls back its key and may succeed after a restock. Closing the tab ends sessionStorage-based recovery. [Browser recovery](../tests/recovery/response.spec.ts) · [Simultaneous replay](../tests/concurrency/replay.spec.ts) · [Boundary cases](../tests/boundary/contracts.spec.ts)

## Browser, viewport and accessibility scope

Six existing cases run in each of three desktop engines at 1280 × 900. They cover sign-in return, protected administration, product search, add-to-cart, quantity changes and purchase through history. Keeping the IDs allows one scenario to have three engine-specific outcomes. Two emulated Chromium viewports exercise touch shopping, delivery entry and checkout, and measure the document width on detail, cart, checkout and confirmation. The reports retain actual screenshots. Physical devices, mobile keyboards and branded Safari builds require separate verification. [Project selection](../tests/metadata/projects.ts) · [Mobile test](../tests/mobile/shop.spec.ts) · [Official browser guide](https://playwright.dev/docs/browsers)

Seven populated route states run full-page axe checks with WCAG 2 A/AA, WCAG 2.1 A/AA and best-practice tags. Login also exercises the skip link, focus outline, keyboard submission and native invalid-field focus. The JSON retains individual rule IDs, affected node selectors and rules needing manual review. Those incomplete rules require human judgment. Screen-reader usability, all combinations of zoom/contrast, keyboard-only completion of every flow and WCAG certification are outside this smoke audit. [Accessibility cases](../tests/accessibility/pages.spec.ts) · [Playwright accessibility guide](https://playwright.dev/docs/accessibility-testing)

## Defect laboratory and failure diagnosis

Use `npm.cmd run test:defects -- SEED-002` to run one faulty/corrected pair. A Node module hook changes exactly one known expression in memory for a guarded fixture-server child. A mismatch in the original source stops startup. Application files, normal build entry points, SQLite constraints and test oracles are shared with the corrected execution. No production endpoint selects a fault. The harness accepts exactly one test, one attempt, successful cleanup, the intended numeric discrepancy and an actual matching assertion message. It separately runs the identical test in a fresh corrected process. A server crash, missing observation, unintended pass or unrelated failure fails the harness. [Variants](../tests/defects/variant.mjs) · [Harness](../scripts/defect-lab.mjs) · [Regression oracles](../tests/regression/settlement.spec.ts)

Read the project, test ID, first error and observation in the failing run directory before changing a test. Compare the intended value to the independent SQL or financial oracle. Browser launch failures occur before application behavior can be judged. Keep first failures even after a passing rerun. Raw HTML, traces, screenshots and JSON may contain local session data. Keep them in ignored artifacts.

## Evidence contract

A gate ID identifies one Vitest run, the existing 69 Playwright instances, the advanced projects and a separate defect batch. The gate checks the development file fingerprint and temporary-directory count on both sides. Raw HTML, JSON and JUnit are retained for Playwright, and JSON, JUnit and coverage for Vitest. The selected portable v1 records include source-report paths and hashes, environment and timing, logical-case IDs, project, repeat index, attempts, results and SQL/browser observations. `commit: null` identifies this workspace's lack of a Git commit. The reviewed evidence retains failures from earlier investigations as a distinct historical dataset.

Count each ID once for logical coverage. Count each project/repetition for execution volume. Use elapsed runner time for a whole run, and identify sums of per-case durations as worker time. The normal regression denominator excludes the six fault-demonstration executions. Accessibility context links identify related functional workflows and contribute no independent functional passing credit. Requirements use the original risk and wording. Their scope gates and actual execution results determine disposition. [Evidence assembly](../scripts/phase3-evidence.mjs) · [Traceability checks](../scripts/check-traceability.mjs) · [Requirements and scope](evidence/phase-3/requirements.json)
