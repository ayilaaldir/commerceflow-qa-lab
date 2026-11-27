# Defect investigations

Three genuine accessibility findings and three intentionally seeded test-effectiveness demonstrations were investigated on 27 November 2026. Each record includes the original symptom, the reason it occurred and the result of running the same regression after correction. [Machine-readable reports](../docs/evidence/phase-3/defects.json) · [Laboratory operation](../docs/advanced-quality.md)

## A11Y-001 · Visible control labels differ from their accessible names

| Field | Record |
| --- | --- |
| Classification and status | genuine · fixed and verified |
| Component, severity and priority | Store header and detail purchase button · serious severity · high priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | CAT-001, CART-003 (affected workflow context) |
| Regression cases | A11Y-DETAIL-001, A11Y-LOGIN-001 |

**Reproduce.** Open a populated product detail or the login page at desktop width. Compare visible text and accessible name for brand, cart count and detail purchase action. Run `npm.cmd run test:accessibility -- --grep A11Y-DETAIL-001`. The current source contains the correction. The earlier report preserves the failing state.

**Expected.** Visible label appears in the accessible name for speech input. **Observed.** axe reported label-content-name-mismatch on the brand and cart across seven routes and the purchase button on detail.

**Cause and correction.** Adjacent JSX text lacked separation and the detail action inserted the product into a different phrase. Separate visible brand and cart text and render the same purchase phrase as its accessible name.

**Execution.** The initial audit reported `label-content-name-mismatch` on 7 of seven route states. The final audit passed all seven. [Original findings](../docs/evidence/phase-3/investigations.json)

Finding limited to the tested page states and axe rules. Requirement references identify affected workflows.

## A11Y-002 · Service information outside page landmarks

| Field | Record |
| --- | --- |
| Classification and status | genuine · fixed and verified |
| Component, severity and priority | Store shell · moderate severity · medium priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | CAT-001 (affected workflow context) |
| Regression cases | A11Y-CATALOG-001, A11Y-LOGIN-001 |

**Reproduce.** Open any reviewed storefront route. Run the region rule and inspect the shipping information above the header. Run `npm.cmd run test:accessibility -- --grep A11Y-CATALOG-001`. The current source contains the correction. The earlier report preserves the failing state.

**Expected.** Page information belongs to a navigable landmark. **Observed.** The service-bar region fell outside all landmarks on seven routes.

**Cause and correction.** The shell used a standalone div before the header. Use a complementary landmark named Store information.

**Execution.** The initial audit reported `region` on 7 of seven route states. The final audit passed all seven. [Original findings](../docs/evidence/phase-3/investigations.json)

Finding limited to the tested page states and axe rules. Requirement references identify affected workflows.

## A11Y-003 · Catalog skips a heading level

| Field | Record |
| --- | --- |
| Classification and status | genuine · fixed and verified |
| Component, severity and priority | Product listing · moderate severity · medium priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | CAT-001 (affected workflow context) |
| Regression cases | A11Y-CATALOG-001 |

**Reproduce.** Open the standalone populated catalog. Inspect headings from Shop the catalog through its first product. Run `npm.cmd run test:accessibility -- --grep A11Y-CATALOG-001`. The current source contains the correction. The earlier report preserves the failing state.

**Expected.** Product headings follow the catalog heading by one level. **Observed.** axe identified the transition from the standalone h1 to an h3.

**Cause and correction.** The home and standalone catalog shared a fixed h3 card. Select h2 under the standalone h1 and h3 under the home catalog h2.

**Execution.** The initial audit reported `heading-order` on 1 of seven route states. The final audit passed all seven. [Original findings](../docs/evidence/phase-3/investigations.json)

Finding limited to the tested page states and axe rules. Requirement references identify affected workflows.

## SEED-001 · Discount cap omitted

| Field | Record |
| --- | --- |
| Classification and status | intentionally seeded · detected and corrected variant verified |
| Component, severity and priority | Coupon pricing · high severity · high priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | DISC-002, DATA-001 |
| Regression cases | REG-DISC-001 |

**Reproduce.** Two headphones at Rp425,000 and DESK10. Apply DESK10 and compare its discount to the independent cap. Run `npm.cmd run test:defects -- SEED-001`. The harness runs both variants.

**Expected.** Rp50,000 discount. **Observed.** The faulty variant returned Rp85,000.

**Cause and correction.** The variant omitted the coupon cap from the minimum. Use the application's original capped calculation.

**Execution.** The faulty assertion measured 85000 against 50000. The corrected execution measured 50000. [Reviewed defect results](../docs/evidence/phase-3/defects.json)

Fault exists only in the selected test child. This is a test-effectiveness demonstration.

## SEED-002 · Duplicate submission loses an approved receipt

| Field | Record |
| --- | --- |
| Classification and status | intentionally seeded · detected and corrected variant verified |
| Component, severity and priority | Checkout replay · high severity · high priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | ORD-004, DATA-003 |
| Regression cases | REG-IDEMP-001 |

**Reproduce.** A successful single-item purchase with a stored buyer-scoped key. Resubmit the same request and inspect its HTTP response, order count and stock. Run `npm.cmd run test:defects -- SEED-002`. The harness runs both variants.

**Expected.** HTTP 200 and original receipt. **Observed.** The faulty variant returned HTTP 402 for an already paid order.

**Cause and correction.** The variant dropped the stored order ID on replay, entering the decline branch. Return the recorded order ID on a matching replay.

**Execution.** The faulty assertion measured 402 against 200. The corrected execution measured 200. [Reviewed defect results](../docs/evidence/phase-3/defects.json)

Fault exists only in the selected test child. This is a test-effectiveness demonstration.

## SEED-003 · Only one unit deducted for a two-unit sale

| Field | Record |
| --- | --- |
| Classification and status | intentionally seeded · detected and corrected variant verified |
| Component, severity and priority | Checkout inventory transaction · critical severity · high priority |
| Environment | Local Windows x64, Node 26.13, isolated synthetic store; desktop Chromium for accessibility. |
| Requirements | ORD-002, DATA-002, DATA-003 |
| Regression cases | REG-STOCK-001 |

**Reproduce.** A two-unit notebook order with sufficient stock. Compare purchased quantity with independent before and after stock reads. Run `npm.cmd run test:defects -- SEED-003`. The harness runs both variants.

**Expected.** Stock falls by two units. **Observed.** The faulty variant deducted one unit for a paid two-unit line.

**Cause and correction.** The variant bound a literal one to the quantity decrement. Bind the line quantity for each conditional stock update.

**Execution.** The faulty assertion measured 1 against 2. The corrected execution measured 2. [Reviewed defect results](../docs/evidence/phase-3/defects.json)

Fault exists only in the selected test child. This is a test-effectiveness demonstration.
