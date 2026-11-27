import { randomUUID } from "node:crypto";
import { test, expect } from "./fixture.ts";
import { scenario } from "../metadata/case.ts";
import { newCustomer } from "../data/shop.ts";
import { addItem, checkout } from "../helpers/api.ts";
import { available, orderCount, verifyIntegrity } from "../database/verify.ts";

test(
  ...scenario(
    "CONC-IDEMP-001",
    "Two API processes receive one buyer's identical purchase simultaneously",
    "ORD-004 ORD-002 DATA-003",
    "One call creates the order and its concurrent duplicate retrieves the same receipt; stock and settlement move once.",
  ),
  async ({ cluster }, info) => {
    const { customers, db, race, pids } = cluster;
    const sessions = customers.slice(0, 2);
    const identity = newCustomer();
    expect(
      (
        await sessions[0].post("/api/auth/register", { data: identity })
      ).status(),
    ).toBe(201);
    expect(
      (await sessions[1].post("/api/auth/login", { data: identity })).status(),
    ).toBe(200);
    const stock = available(db, 8),
      cart = await addItem(sessions[0], 8, 2),
      key = randomUUID();
    const responses = await race(
      sessions.map((ctx, i) => ({
        peer: i,
        run: () => checkout(ctx, cart.quote, "success", key),
      })),
    );
    const statuses = responses.map((r) => r.status());
    expect([...statuses].sort()).toEqual([200, 201]);
    expect(await responses[0].json()).toEqual(await responses[1].json());
    expect(orderCount(db)).toBe(1);
    expect(available(db, 8)).toBe(stock - 2);
    expect(
      db.prepare("SELECT count(*) n FROM payment_simulations").get()?.n,
    ).toBe(1);
    verifyIntegrity(db);
    info.annotations.push({
      type: "observation",
      description: JSON.stringify({
        pids,
        statuses,
        initial: stock,
        remaining: available(db, 8),
        orders: orderCount(db),
        integrity: "ok",
      }),
    });
  },
);
