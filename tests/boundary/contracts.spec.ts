import { randomUUID } from "node:crypto";
import { test, expect } from "../fixtures/store.ts";
import { scenario } from "../metadata/case.ts";
import { addItem, checkout, checkError, getCart } from "../helpers/api.ts";
import { available, verifyIntegrity, orderCount } from "../database/verify.ts";

test(
  ...scenario(
    "API-BOUND-001",
    "A settled decline replays once and a changed intention requires a fresh key",
    "ORD-003 ORD-004",
    "Two 402 responses share one decline, changed content gets 409 and a fresh approval settles once.",
  ),
  async ({ lab, customer }) => {
    const c = await addItem(customer),
      key = randomUUID(),
      stock = available(lab.db, 1);
    for (let i = 0; i < 2; i++)
      await checkError(
        await checkout(customer, c.quote, "decline", key),
        402,
        "PAYMENT_DECLINED",
      );
    await checkError(
      await checkout(customer, c.quote, "success", key),
      409,
      "KEY_REUSED",
    );
    expect(orderCount(lab.db)).toBe(0);
    expect(available(lab.db, 1)).toBe(stock);
    expect((await checkout(customer, c.quote)).status()).toBe(201);
    expect(
      lab.db
        .prepare("SELECT outcome FROM payment_simulations ORDER BY id")
        .all(),
    ).toEqual([{ outcome: "decline" }, { outcome: "success" }]);
    verifyIntegrity(lab.db);
  },
);
test(
  ...scenario(
    "API-BOUND-002",
    "A stock conflict can be retried after restocking",
    "ORD-004 ORD-002 DATA-002",
    "409 leaves no settlement or reserved key. Restoring supply converts that same intention into one 201.",
  ),
  async ({ lab, customer, admin }) => {
    const c = await addItem(customer, 8, 2),
      key = randomUUID();
    const set = (stock: number) =>
      admin.patch("/api/admin/products/8/stock", { data: { stock } });
    expect((await set(1)).status()).toBe(200);
    await checkError(
      await checkout(customer, c.quote, "success", key),
      409,
      "STOCK_LOW",
    );
    expect(
      lab.db.prepare("SELECT count(*) n FROM idempotency_records").get()?.n,
    ).toBe(0);
    expect((await set(2)).status()).toBe(200);
    expect((await checkout(customer, c.quote, "success", key)).status()).toBe(
      201,
    );
    expect(available(lab.db, 8)).toBe(0);
    verifyIntegrity(lab.db);
  },
);
test(
  ...scenario(
    "API-BOUND-003",
    "Malformed JSON and a string quantity preserve a valid cart",
    "CART-001 CART-003",
    "Syntax and schema errors both return JSON 400 and the original monetary quote survives.",
  ),
  async ({ customer }) => {
    const before = await addItem(customer);
    await checkError(
      await customer.post("/api/cart/items", {
        data: '{"quantity":',
        headers: { "Content-Type": "application/json" },
      }),
      400,
      "REQUEST_ERROR",
    );
    await checkError(
      await customer.patch("/api/cart/items/1", { data: { quantity: "2" } }),
      400,
      "VALIDATION",
    );
    expect(await getCart(customer)).toEqual(before);
  },
);
