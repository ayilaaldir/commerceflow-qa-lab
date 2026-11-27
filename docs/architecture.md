# Architecture

## System under test

```mermaid
flowchart LR
  Browser["Browser · React store"] -->|same-origin /api| Proxy["Vite development proxy"]
  Proxy --> API["Express routes and Zod validation"]
  Built["Production React assets"] -->|served locally by| API
  API --> Session["Session and role checks"]
  Session --> Rules["Catalog, cart and checkout"]
  Rules --> DB[(Local SQLite)]
  CLI["Seed and reset CLI"] --> DB
  Vitest["Baseline Vitest"] --> Isolated["Fresh in-memory API and SQLite"]
```

The development server proxies /api to loopback. The built Express entry point can also serve the Vite dist directory and SPA deep links. apps/api/src/contracts.ts contains the validation and response schemas. The frontend imports their types only. scripts/openapi.ts derives the committed OpenAPI 3.1 contract from the registered routes. docs/openapi.json can be read offline.

## Database relationships

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : authenticates
  USERS ||--|| CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  PRODUCTS ||--o{ CART_ITEMS : selected
  CATEGORIES ||--o{ PRODUCTS : groups
  CATEGORIES o|--o{ COUPONS : limits
  COUPONS o|--o{ CARTS : applies
  USERS ||--o{ ORDERS : places
  COUPONS o|--o{ ORDERS : recorded
  ORDERS ||--|{ ORDER_ITEMS : snapshots
  PRODUCTS ||--o{ ORDER_ITEMS : identifies
  USERS ||--o{ PAYMENT_SIMULATIONS : attempts
  ORDERS o|--|| PAYMENT_SIMULATIONS : settles
  USERS ||--o{ IDEMPOTENCY_RECORDS : scopes
  PAYMENT_SIMULATIONS ||--|| IDEMPOTENCY_RECORDS : replays
```

The SQL schema in apps/api/sql/schema.sql is authoritative. STRICT tables, foreign keys, unique session digests, case-insensitive unique emails, unique cart lines and per-user retry keys constrain writes. Stock, quantity, amount and totals checks reject invalid values. Product-category/price and order-owner/time indexes support browsing. Failed payments have a null order ID. Order snapshots preserve history after an inventory change.

## Checkout transaction

```mermaid
flowchart TD
  A["Authenticate and validate body and key"] --> B["BEGIN IMMEDIATE"]
  B --> C{"Existing user and key?"}
  C -->|yes| D{"Matching payload?"}
  D -->|yes| E["Return recorded result"]
  D -->|no| F["Reject conflicting request"]
  C -->|no| G["Reprice, validate quote, coupon and stock"]
  G --> H{"Simulated outcome"}
  H -->|decline| I["Record decline and retry key"]
  H -->|success| J["Insert order and items, deduct stock, clear cart"]
  J --> K["Record success and retry key"]
  I --> L["COMMIT, return 402"]
  K --> M["COMMIT, return order"]
  G -->|invalid state| N["ROLLBACK"]
  J -->|write failure| N
```

## Planned automation architecture

```mermaid
flowchart LR
  Fixtures["Independent synthetic fixtures"] --> Browser["Playwright UI / E2E"]
  Fixtures --> Requests["Playwright APIRequestContext"]
  Browser --> SUT["Temporary store and API"]
  Requests --> SUT
  SQL["SQL integrity checks"] --> DB[(Isolated SQLite)]
  SUT --> DB
  K6["Bounded local or CI k6"] --> SUT
  Runs["Runner outputs, traces, logs"] --> Sanitize["Provenance and sanitization"]
  Specs["Risk-ranked requirement IDs"] --> Sanitize
  Sanitize --> Portal["Static public evidence portal"]
```

The browser, API, SQL and k6 runners work locally. The static evidence portal consumes reviewed run data. GitHub Actions workflow definitions are available for hosted verification. Database maintenance is CLI-only. Development and test files use fixed workspace-local names under .local. Vitest creates an independent database per integration scenario. Concurrency and recovery tests also use isolated per-attempt listeners. [Concurrency and recovery sequence diagrams](advanced-quality.md)
