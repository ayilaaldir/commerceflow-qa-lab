import { randomUUID } from "node:crypto";
import { test, expect } from "../fixtures/store.ts";
import { scenario } from "../metadata/case.ts";
import { addItem, checkout } from "../helpers/api.ts";
import { available, verifyIntegrity, orderCount } from "../database/verify.ts";
import type { TestInfo } from "@playwright/test";
function observe(
  info: TestInfo,
  metric: string,
  expected: number,
  actual: number,
  inputs: Record<string, number>,
) {
  info.annotations.push({
    type: "observation",
    description: JSON.stringify({ metric, inputs, expected, actual }),
  });
  expect(actual, "Settlement invariant " + metric).toBe(expected);
}
test(
  ...scenario(
    "REG-DISC-001",
    "DESK10 caps the discount on two headphones",
    "DISC-002 DATA-001",
    "Ten percent of Rp850,000 is Rp85,000, capped at Rp50,000.",
  ),
  async ({ customer }, info) => {
    await addItem(customer, 1, 2);
    const r = await customer.put("/api/cart/coupon", {
      data: { code: "DESK10" },
    });
    expect(r.status()).toBe(200);
    const totals = await r.json();
    observe(info, "discount-cap", 50000, totals.discount, {
      price: 425000,
      quantity: 2,
      percent: 10,
      cap: 50000,
    });
    expect(totals.total).toBe(800000);
  },
);
test(
  ...scenario(
    "REG-IDEMP-001",
    "An approved checkout retry retrieves the paid receipt",
    "ORD-004 DATA-003",
    "The retry returns HTTP 200 with the original order and one settlement.",
  ),
  async ({ customer, lab }, info) => {
    const c = await addItem(customer),
      key = randomUUID(),
      stock = available(lab.db, 1);
    const first = await checkout(customer, c.quote, "success", key);
    expect(first.status()).toBe(201);
    const replay = await checkout(customer, c.quote, "success", key);
    expect(orderCount(lab.db)).toBe(1);
    expect(available(lab.db, 1)).toBe(stock - 1);
    verifyIntegrity(lab.db);
    observe(info, "approved-replay-status", 200, replay.status(), {
      requests: 2,
      orders: orderCount(lab.db),
    });
    expect(await replay.json()).toEqual(await first.json());
  },
);
test(
  ...scenario(
    "REG-STOCK-001",
    "Stock deduction matches the paid two-unit line",
    "ORD-002 DATA-002 DATA-003",
    "An independent reader sees two sold units removed from physical inventory.",
  ),
  async ({ customer, lab }, info) => {
    const before = available(lab.db, 8);
    const c = await addItem(customer, 8, 2);
    const sale = await checkout(customer, c.quote);
    expect(sale.status()).toBe(201);
    const units = lab.db
      .prepare("SELECT quantity FROM order_items WHERE product_id=8")
      .get()?.quantity;
    expect(units).toBe(2);
    verifyIntegrity(lab.db);
    observe(info, "stock-deduction", 2, before - available(lab.db, 8), {
      before,
      after: available(lab.db, 8),
      units: Number(units),
    });
  },
);
