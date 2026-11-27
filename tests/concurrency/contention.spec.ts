import { test, expect } from "./fixture.ts";
import { scenario } from "../metadata/case.ts";
import { addItem, checkout, checkError } from "../helpers/api.ts";
import { available, orderCount, verifyIntegrity } from "../database/verify.ts";
import type { APIRequestContext } from "@playwright/test";

function setStock(ctx: APIRequestContext, id: number, stock: number) {
  return ctx.patch("/api/admin/products/" + id + "/stock", { data: { stock } });
}
for (const [id, title, overlap] of [
  ["CONC-ORD-002", "Three customers request six units from four", false],
  [
    "CONC-ORD-003",
    "Overlapping multi-item orders commit every line or none",
    true,
  ],
] as const) {
  test(
    ...scenario(
      id,
      title,
      "ORD-005 ORD-002 DATA-002 DATA-003",
      "Only satisfiable orders settle, each buyer's lines and each SKU reconcile.",
    ),
    async ({ cluster }, info) => {
      const { db, admins, customers, race, pids } = cluster;
      const buyers = customers.slice(0, overlap ? 2 : 3),
        initial = overlap ? 1 : 4,
        quantity = overlap ? 1 : 2;
      expect((await setStock(admins[0], 8, initial)).status()).toBe(200);
      const privateStock = [available(db, 1), available(db, 2)];
      const quotes = await Promise.all(
        buyers.map(async (ctx, i) => {
          if (overlap) await addItem(ctx, i + 1, 1);
          return (await addItem(ctx, 8, quantity)).quote;
        }),
      );
      const responses = await race(
        buyers.map((ctx, i) => ({
          peer: i % 2,
          run: () => checkout(ctx, quotes[i]),
        })),
      );
      const statuses = responses.map((r) => r.status());
      const sold = statuses.filter((s) => s === 201).length;
      expect(sold).toBe(initial / quantity);
      expect(orderCount(db)).toBe(sold);
      for (const [i, r] of responses.entries()) {
        const success = r.status() === 201;
        if (!success) await checkError(r, 409, "STOCK_LOW");
        const history = await (await buyers[i].get("/api/orders")).json();
        expect(history.items).toHaveLength(success ? 1 : 0);
        if (success) {
          const lines = db
            .prepare(
              "SELECT product_id,quantity FROM order_items WHERE order_id=? ORDER BY product_id",
            )
            .all(history.items[0].id);
          expect(lines).toEqual([
            ...(overlap ? [{ product_id: i + 1, quantity: 1 }] : []),
            { product_id: 8, quantity },
          ]);
        }
        if (overlap)
          expect(available(db, i + 1)).toBe(privateStock[i] - Number(success));
      }
      expect(available(db, 8)).toBe(initial - sold * quantity);
      expect(
        db.prepare("SELECT count(*) n FROM payment_simulations").get()?.n,
      ).toBe(sold);
      verifyIntegrity(db);
      info.annotations.push({
        type: "observation",
        description: JSON.stringify({
          pids,
          statuses,
          initial,
          quantity,
          remaining: available(db, 8),
          orders: sold,
          integrity: "ok",
          foreignKeyViolations: 0,
        }),
      });
    },
  );
}
test(
  ...scenario(
    "CONC-INV-001",
    "Absolute replacements serialize, negative edits cannot win",
    "DATA-002",
    "Both absolute values are acknowledged and the last writer wins. A rejected negative edit cannot overwrite zero.",
  ),
  async ({ cluster }, info) => {
    const { db, admins, race, pids } = cluster;
    const responses = await race(
      [2, 7].map((stock, i) => ({
        peer: i,
        run: () => setStock(admins[i], 1, stock),
      })),
    );
    expect(responses.map((r) => r.status())).toEqual([200, 200]);
    expect(
      await Promise.all(responses.map(async (r) => (await r.json()).stock)),
    ).toEqual([2, 7]);
    const final = available(db, 1);
    expect([2, 7]).toContain(final);
    const [zero, negative] = await race(
      [0, -1].map((stock, i) => ({
        peer: i,
        run: () => setStock(admins[i], 1, stock),
      })),
    );
    expect(zero.status()).toBe(200);
    await checkError(negative, 400, "VALIDATION");
    expect(available(db, 1)).toBe(0);
    verifyIntegrity(db);
    info.annotations.push({
      type: "observation",
      description: JSON.stringify({
        pids,
        edits: [2, 7],
        afterBoth: final,
        nearZeroStatuses: [zero.status(), negative.status()],
        remaining: available(db, 1),
        integrity: "ok",
      }),
    });
  },
);
test(
  ...scenario(
    "CONC-INV-002",
    "An absolute edit to zero overlaps checkout",
    "DATA-002 ORD-002 ORD-005",
    "The only legal outcomes are a committed sale before replacement or a stock conflict after it.",
  ),
  async ({ cluster }, info) => {
    const { db, admins, customers, race, pids } = cluster;
    expect((await setStock(admins[1], 1, 1)).status()).toBe(200);
    const c = await addItem(customers[0]);
    const [sale, edit] = await race([
      { peer: 0, run: () => checkout(customers[0], c.quote) },
      { peer: 1, run: () => setStock(admins[1], 1, 0) },
    ]);
    expect(edit.status()).toBe(200);
    const sold = Number(sale.status() === 201);
    if (!sold) await checkError(sale, 409, "STOCK_LOW");
    expect(orderCount(db)).toBe(sold);
    expect(
      db.prepare("SELECT COALESCE(SUM(quantity),0) n FROM order_items").get()
        ?.n,
    ).toBe(sold);
    expect(
      db.prepare("SELECT COUNT(*) n FROM payment_simulations").get()?.n,
    ).toBe(sold);
    expect(available(db, 1)).toBe(0);
    verifyIntegrity(db);
    info.annotations.push({
      type: "observation",
      description: JSON.stringify({
        pids,
        initial: 1,
        sale: sale.status(),
        edit: edit.status(),
        remaining: available(db, 1),
        orders: sold,
        integrity: "ok",
      }),
    });
  },
);
