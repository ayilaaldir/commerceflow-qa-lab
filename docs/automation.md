# Phase 2 automation

Run these commands in PowerShell at the repository root. Use the committed lockfile and a supported Node runtime. Phase 2 was exercised on Windows x64 with Node 26.13.0, npm 11.20.0 and Playwright Test 1.65.1.

```powershell
npm.cmd ci --cache .npm-cache
npm.cmd run test:install
npm.cmd run verify:phase2
```

The installer puts Playwright’s matching Chromium and headless shell under .local/pw-browsers. The full verification command runs lint, TypeScript, both builds, metadata validation, coverage-enabled Vitest and both Playwright projects. The application servers are started by the fixtures. For individual browser runs, build the storefront first with `npm.cmd run build`. Rebuild it after frontend changes.

## Architecture

```mermaid
flowchart TD
  Runner["Playwright · API and Chromium projects"] --> Fixture["Per-test lab fixture"]
  Fixture --> Dir["New physical case directory"]
  Fixture --> Child["Owned Node child · loopback HTTP"]
  Dir --> DB[("Fresh SQLite file")]
  Child --> Seed["Production schema and deterministic seed"]
  Seed --> DB
  Child --> Health["IPC ready, then HTTP health assertion"]
  Health --> API["APIRequestContext"]
  Health --> UI["Isolated browser context"]
  UI --> Static["Built React storefront"]
  Static --> Express["Real Express routes"]
  API --> Express
  Express --> DB
  Fixture --> SQL["Independent read-only SQL connection"]
  SQL --> DB
  API --> Results["Runner reports and failure diagnostics"]
  UI --> Results
  Results --> Review["Allowlisted case results and mapping"]
  Fixture --> Cleanup["Dispose contexts, close SQLite, await child exit, remove case files"]
```

### Fixture lifecycle

[The fixture](../tests/fixtures/store.ts) owns a new temporary directory, child process and database for **each test attempt**. Browser binaries may be reused within a worker. Browser contexts, sessions, carts, inventory and retry records are scoped to the test. Two workers run by default. Independent tests can safely use product ID 1 and the same account email because their database files differ.

[The child](../tests/fixtures/server.ts) requires IPC from its owner, validates the case path and exclusively creates store.sqlite. It reads the real schema, turns on foreign keys, invokes the application seed with fresh random passwords, then serves the real API and built storefront. The coupon date is 2026-01-15. Session expiration uses real time. Test credentials travel through local IPC and stay in memory. Browser login helpers authenticate through the normal API. The automation entry point never reads LAB_DB, a development password file or a database path from .env.

The OS assigns free loopback ports. After the server announces its actual address, the fixture checks /api/health. Authenticated API contexts use the API origin. The page uses the storefront origin. To bind particular test ports, set CF_API_BASE_URL and CF_UI_BASE_URL to unused http://127.0.0.1 origins with explicit ports. Parallel workers add their parallel index. Ports 4100 and 5173 are reserved for development. An occupied port fails startup. These settings bind **new fixture-owned listeners** on this machine.

[Path validation](../tests/fixtures/paths.ts) restricts databases to physically verified .local/automation-db/case-* directories. Normal teardown closes the read-only connection, disconnects IPC, waits for the child, and removes only recognized regular SQLite files from the verified case directory. An unexpected file stops cleanup. A hard OS kill can leave an abandoned private case directory. Subsequent runs allocate fresh paths. The development and named test database reset scripts play no part in automation.

### Tests and oracles

| Layer | Files and purpose |
| --- | --- |
| Unit | apps/api/test/pricing.test.ts covers integer balances, exact boundaries, aggregate rounding, caps and eligibility. |
| Integration | apps/api/test/store.test.ts exercises HTTP and SQLite together, including the preserved interrupted-write and last-unit race cases. |
| API | tests/api uses APIRequestContext without starting Chromium. Small helpers create carts and checkout requests. Status codes, independently authored response models, owner scope, persisted changes and errors give complementary assertions. |
| UI/E2E | tests/e2e checks user-observable behavior in Chromium. Account, catalog, cart, checkout and inventory page objects encapsulate repeated business actions. Assertions remain visible in the tests. |
| SQL | tests/database/invariants.sql returns violating rows. verify.ts also runs integrity_check and foreign_key_check. Tests separately assert expected quantities, owner, line prices, settlement, replay and resulting balances. |

[Response schemas](../tests/schemas/responses.ts) check selected documented fields against independent Zod models. The [OpenAPI contract](openapi.json) remains the API reference. Full operation-by-operation OpenAPI conformance remains unmeasured. Catalog tests derive names and sort order through read-only SQL. Purchase tests calculate money independently of the application pricing function. Prefer roles, labels, accessible names and web-first assertions. The cart totals object uses the definition immediately following its named term.

The quantity UI exposes step buttons. Browser tests exercise disabled lower, stock and ten-unit boundaries. Negative, missing and fractional numeric payloads belong at the API layer. Ownership tests use two isolated customer sessions and the available owner-scoped routes. Concurrency remains covered by the original baseline; the larger contention laboratory is planned for Phase 3.

## Commands

| PowerShell command | Result |
| --- | --- |
| `npm.cmd run dev` | Start the normal local store and development API |
| `npm.cmd run test:unit`, `npm.cmd run test:integration` | Run one Vitest layer |
| `npm.cmd test` | Run both Vitest files |
| `npm.cmd run test:vitest` | Generate Vitest JSON, JUnit and V8 coverage in a unique run directory |
| `npm.cmd run test:coverage` | Inspect scoped coverage for commerce.ts and auth.ts |
| `npm.cmd run test:api`, `npm.cmd run test:e2e` | Run one Playwright project |
| `npm.cmd run test:e2e -- tests/e2e/catalog/discovery.spec.ts` | Run one file |
| `npm.cmd run test:e2e -- --grep E2E-ORD-001 --headed` | Watch the receipt-to-database journey |
| `npm.cmd run test:api -- --grep API-ORD-005` | Run a single idempotency case |
| `npm.cmd run test:smoke`, `npm.cmd run test:db` | Filter by @smoke or @db across projects |
| `npm.cmd run test:smoke -- --repeat-each=2` | Repeat each selected scenario with a fresh fixture |
| `npm.cmd run test:metadata` | Discover both runners’ tests, reject duplicate IDs and invalid mappings, write artifacts/metadata/inventory.json |
| `npm.cmd run test:automation` | Run all normal Playwright cases |
| `npm.cmd run report` | Open the most recent normal HTML report on loopback |
| `npm.cmd run report -- <run-directory>/html` | Open a specific HTML report |
| `npm.cmd run test:diagnostics` | Intentionally fail one anonymous catalog assertion to verify screenshot and trace capture |

### Reports and evidence

Each Playwright invocation gets its own artifacts/phase-2 timestamp, suite label and random suffix. Inside are html/index.html, results.json, junit.xml, summary.json and diagnostics/. Raw output is private. Failure traces can include request bodies and session cookies. HTML and JSON may include local paths. The diagnostic probe is opt-in and excluded from ordinary suites and case inventory.

The default retry count is zero. With `--retries=1`, inspect the first attempt and the retry separately. A failure followed by success has a flaky outcome. Per-attempt records preserve passed, failed, timedOut, interrupted and skipped statuses. Discovered cases absent from an execution are unavailable in its mapping. Count distinct IDs separately from test executions, repeated runs and retry attempts.

Generate a reviewable snapshot after choosing a combined Playwright run and a coverage-enabled Vitest run. The final command below prints its output directory.

```powershell
npm.cmd run test:metadata
$pwRun = Get-ChildItem artifacts/phase-2 -Directory -Filter '*-all-*' | Sort-Object Name -Descending | Select-Object -First 1
$unitRun = Get-ChildItem artifacts/phase-2 -Directory -Filter '*-vitest-*' | Sort-Object Name -Descending | Select-Object -First 1
node scripts/phase2-evidence.mjs $pwRun.FullName $unitRun.FullName
```

Use runs from the same source revision and inspect their timestamps and status. The snapshot includes only case metadata, outcomes, durations, run provenance, scoped coverage and requirement mappings. Inspect the files before retaining a copy. The reviewed Phase 2 snapshot is under docs/evidence/phase-2. Phase 1 evidence is retained separately. See [reviewed execution data](evidence/phase-2/execution.json) for executed checks and limits.
