import { test, expect } from "./fixture.ts";
import { scenario } from "../metadata/case.ts";
import { addItem, checkout, checkError } from "../helpers/api.ts";
import { available, orderCount, verifyIntegrity } from "../database/verify.ts";

test(
  ...scenario(
    "CONC-ORD-001",
    "Independent buyers contend for the last unit",
    "ORD-005 ORD-002 DATA-002 DATA-003",
    "Exactly one completed sale, one stock conflict, one settled item and zero remaining units.",
  ),
  async ({ cluster }, info) => {
    const { db, customers, admins, race, pids } = cluster;
    expect(
      (
        await admins[0].patch("/api/admin/products/1/stock", {
          data: { stock: 1 },
        })
      ).status(),
    ).toBe(200);
    const buyers = customers.slice(0, 2);
    const carts = await Promise.all(buyers.map((ctx) => addItem(ctx)));
    const responses = await race(
      buyers.map((ctx, i) => ({
        peer: i,
        run: () => checkout(ctx, carts[i].quote),
      })),
    );
    const statuses = responses.map((r) => r.status());
    expect([...statuses].sort()).toEqual([201, 409]);
    const loser = statuses.indexOf(409),
      winner = 1 - loser;
    await checkError(responses[loser], 409, "STOCK_LOW");
    const receipt = await responses[winner].json();
    for (const [i, ctx] of buyers.entries()) {
      const history = await (await ctx.get("/api/orders")).json();
      expect(history.items.map((o: { id: string }) => o.id)).toEqual(
        i === winner ? [receipt.id] : [],
      );
    }
    expect(orderCount(db)).toBe(1);
    expect(
      db.prepare("SELECT product_id,quantity FROM order_items").all(),
    ).toEqual([{ product_id: 1, quantity: 1 }]);
    expect(available(db, 1)).toBe(0);
    verifyIntegrity(db);
    info.annotations.push({
      type: "observation",
      description: JSON.stringify({
        pids,
        arrivals: 2,
        statuses,
        initial: 1,
        remaining: available(db, 1),
        orders: orderCount(db),
        integrity: "ok",
        foreignKeyViolations: 0,
      }),
    });
  },
);
