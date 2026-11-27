import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { randomUUID } from "node:crypto";
import { addItem, getCart, checkError, checkout } from "../../helpers/api.ts";
import { order } from "../../schemas/responses.ts";
import { delivery, checkoutInput } from "../../data/shop.ts";
import {
  verifyIntegrity,
  orderCount,
  available,
} from "../../database/verify.ts";

test(
  ...scenario(
    "API-ORD-001",
    "Successful multi-line order reconciles with stored order and settlement",
    "ORD-002 CART-003 DATA-001 DATA-002 DATA-003",
    "Stored line totals, payment, stock deltas and cleared cart reconcile.",
    "@smoke @db",
  ),
  async ({ customer, lab }) => {
    const before = [available(lab.db, 1), available(lab.db, 8)];
    await addItem(customer);
    const c = await addItem(customer, 8, 2);
    const r = await checkout(customer, c.quote);
    expect(r.status()).toBe(201);
    const o = order.parse(await r.json());
    expect(o).toMatchObject({
      delivery,
      subtotal: 425000 + 2 * 75000,
      total: 575000,
      shipping: 0,
    });
    expect([available(lab.db, 1), available(lab.db, 8)]).toEqual([
      before[0] - 1,
      before[1] - 2,
    ]);
    expect(
      lab.db
        .prepare(
          "SELECT SUM(quantity*price) amount FROM order_items WHERE order_id=?",
        )
        .get(o.id)?.amount,
    ).toBe(o.total);
    expect((await getCart(customer)).items).toEqual([]);
    verifyIntegrity(lab.db);
  },
);

test(
  ...scenario(
    "API-ORD-002",
    "Delivery validation prevents incomplete or blank orders",
    "ORD-001",
    "Missing delivery and trimmed blank address both return 400 without writing an order.",
  ),
  async ({ customer, lab }) => {
    const c = await addItem(customer);
    for (const info of [undefined, { ...delivery, address: "     " }])
      await checkError(
        await customer.post("/api/checkout", {
          data: { ...checkoutInput(c.quote), delivery: info },
          headers: { "Idempotency-Key": randomUUID() },
        }),
        400,
        "VALIDATION",
      );
    expect(orderCount(lab.db)).toBe(0);
  },
);

test(
  ...scenario(
    "API-ORD-003",
    "An empty cart cannot be submitted",
    "ORD-001 DATA-003",
    "An empty quote returns EMPTY_CART without a payment or order.",
  ),
  async ({ customer, lab }) => {
    const c = await getCart(customer);
    await checkError(await checkout(customer, c.quote), 422, "EMPTY_CART");
    expect(orderCount(lab.db)).toBe(0);
    expect(
      lab.db.prepare("SELECT COUNT(*) n FROM payment_simulations").get()?.n,
    ).toBe(0);
  },
);

test(
  ...scenario(
    "API-ORD-004",
    "A decline records the attempt without reducing stock",
    "ORD-003 DATA-001 DATA-002",
    "One declined payment records the correct amount, the cart and stock are preserved.",
    "@smoke @db",
  ),
  async ({ customer, lab }) => {
    const before = available(lab.db, 8);
    const c = await addItem(customer, 8, 2);
    await checkError(
      await checkout(customer, c.quote, "decline"),
      402,
      "PAYMENT_DECLINED",
    );
    expect(await getCart(customer)).toEqual(c);
    expect(available(lab.db, 8)).toBe(before);
    expect(orderCount(lab.db)).toBe(0);
    expect(
      lab.db
        .prepare("SELECT outcome,order_id,amount FROM payment_simulations")
        .all(),
    ).toEqual([{ outcome: "decline", order_id: null, amount: 170000 }]);
    verifyIntegrity(lab.db);
  },
);

test(
  ...scenario(
    "API-ORD-005",
    "Replayed success returns the original order even after cart clearing",
    "ORD-004 ORD-002 DATA-003",
    "The same key produces 201 then 200 with identical records and only one stock deduction.",
    "@smoke @db",
  ),
  async ({ customer, lab }) => {
    const c = await addItem(customer),
      key = randomUUID(),
      before = available(lab.db, 1);
    const a = await checkout(customer, c.quote, "success", key),
      b = await checkout(customer, c.quote, "success", key);
    expect([a.status(), b.status()]).toEqual([201, 200]);
    expect(order.parse(await a.json())).toEqual(order.parse(await b.json()));
    expect(orderCount(lab.db)).toBe(1);
    expect(available(lab.db, 1)).toBe(before - 1);
    expect(
      lab.db.prepare("SELECT COUNT(*) n FROM idempotency_records").get()?.n,
    ).toBe(1);
    verifyIntegrity(lab.db);
  },
);

test(
  ...scenario(
    "API-ORD-006",
    "A conflicting key reuse cannot change a settled outcome",
    "ORD-004 DATA-003",
    "An already committed key with a different intention returns KEY_REUSED.",
    "@db",
  ),
  async ({ customer, lab }) => {
    const c = await addItem(customer),
      key = randomUUID();
    expect((await checkout(customer, c.quote, "success", key)).status()).toBe(
      201,
    );
    await checkError(
      await checkout(customer, c.quote, "decline", key),
      409,
      "KEY_REUSED",
    );
    expect(orderCount(lab.db)).toBe(1);
    verifyIntegrity(lab.db);
  },
);

test(
  ...scenario(
    "API-ORD-007",
    "Changed cart invalidates a previously reviewed quote",
    "CART-003 ORD-001",
    "A stale quote returns QUOTE_CHANGED with both cart lines intact.",
  ),
  async ({ customer, lab }) => {
    const old = await addItem(customer);
    await addItem(customer, 8);
    await checkError(await checkout(customer, old.quote), 409, "QUOTE_CHANGED");
    expect((await getCart(customer)).items.length).toBe(2);
    expect(orderCount(lab.db)).toBe(0);
  },
);

test(
  ...scenario(
    "API-ORD-008",
    "Checkout requires a valid idempotency key",
    "ORD-004",
    "Missing and malformed keys are rejected before creating an order.",
  ),
  async ({ customer, lab }) => {
    const c = await addItem(customer);
    await checkError(
      await customer.post("/api/checkout", { data: checkoutInput(c.quote) }),
      400,
      "VALIDATION",
    );
    await checkError(
      await checkout(customer, c.quote, "success", "invalid"),
      400,
      "VALIDATION",
    );
    expect(orderCount(lab.db)).toBe(0);
  },
);

test(
  ...scenario(
    "API-ORD-009",
    "Stock is checked again at checkout",
    "CART-002 DATA-002 ORD-002",
    "Stock reduced after review causes a conflict with no completed order.",
    "@db",
  ),
  async ({ customer, admin, lab }) => {
    const c = await addItem(customer, 1, 2);
    expect(
      (
        await admin.patch("/api/admin/products/1/stock", { data: { stock: 1 } })
      ).status(),
    ).toBe(200);
    await checkError(await checkout(customer, c.quote), 409, "STOCK_LOW");
    expect(available(lab.db, 1)).toBe(1);
    expect(orderCount(lab.db)).toBe(0);
    verifyIntegrity(lab.db);
  },
);
