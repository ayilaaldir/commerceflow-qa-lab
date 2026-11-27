# CommerceFlow QA Lab

CommerceFlow QA Lab is an independent QA automation project for a fictional retailer. It exercises checkout, inventory contention, authorization and payment replay, then presents the reviewed results in a static evidence portal.

## Features and stack

- React storefront and Express API backed by SQLite with synthetic seed data.
- Playwright browser and API tests, Vitest unit and integration tests, and read-only SQL assertions.
- k6 OSS workloads against isolated loopback instances.
- Static React evidence portal with a validated JSON manifest, run history, requirements, accessibility findings and performance results.

The storefront, API and SQLite form the system under test. Test runners use isolated databases. The portal reads reviewed static assets and runs independently of the API. [Architecture](docs/architecture.md) · [Business rules](docs/business-rules.md) · [OpenAPI](docs/openapi.json)

## Local setup

Use Node 24.12 or later and npm. The reviewed Windows runs used Node 26.13.0. From the repository root in PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the [storefront](http://127.0.0.1:5173/) or [API health endpoint](http://127.0.0.1:4100/api/health). The API seeds its local database on first use. Run `npm.cmd run accounts` in a private terminal to retrieve the generated synthetic account credentials. [Local checkout walkthrough](docs/walkthrough.md)

## Automated tests

```powershell
npm.cmd run test:install:phase3
npm.cmd run build
npm.cmd run test:e2e -- --grep E2E-ORD-001
npm.cmd run test:api -- --grep API-ORD-005
npm.cmd run test:vitest
```

Use `npm.cmd run test:concurrency -- --grep CONC-ORD-001` for last-unit contention and `npm.cmd run test:defects` for the separately reported faulty and corrected variants. [Automation guide](docs/automation.md) · [Defect investigations](defects/README.md)

## Performance testing

Install k6 OSS, build the API and run `npm.cmd run test:performance:smoke`. Larger workloads run separately against an isolated loopback instance. [Setup, workloads and thresholds](docs/performance.md)

## Evidence portal

Browse the public evidence portal for reviewed local and hosted executions, requirements coverage, and k6 smoke results. The storefront runs locally. [Live evidence portal](https://ayilaaldir.github.io/commerceflow-qa-lab/)

```powershell
npm.cmd run portal:dev
npm.cmd run portal:build
```

The development portal serves at [localhost:4179](http://127.0.0.1:4179/). The static build is in `apps/evidence-portal/dist/`. Use `npm.cmd run portal:preview` to serve that build locally. [Manifest](docs/evidence/phase-5/manifest.json) · [Reviewed data](docs/evidence/phase-5/data.json) · [CI and evidence](docs/ci-evidence.md)

## Verified results

The reviewed hosted baseline records **112 distinct cases, 135 passing ordinary executions, and 20/20 requirements verified within scope**, including 10/10 critical requirements. Browser smoke covers Chromium, Firefox and WebKit. The evidence archive keeps hosted smoke, local performance workloads and seeded-defect demonstrations separate. [Hosted CI status](https://github.com/ayilaaldir/commerceflow-qa-lab/actions/workflows/functional.yml) · [Local performance results](docs/evidence/phase-4/runs.json) · [Defect evidence](docs/evidence/phase-3/defects.json)

## Known limitations

Accessibility evidence covers representative states. The portal is a reviewed snapshot of selected runs. Short loopback workloads provide no production capacity estimate. [Evidence interpretation](docs/advanced-quality.md)

## License

The original project has no top-level license. Bundled third-party notices accompany the [storefront](apps/storefront/public/THIRD-PARTY-NOTICES.txt) and portal build.
