import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { openDatabase, type Database } from "../src/db.ts";
import { createApp } from "../src/app.ts";
import { seed, adminEmail, customerEmail } from "../src/seed.ts";
import { catalogSchema, cartSchema, orderSchema } from "../src/contracts.ts";

let db: Database, server: Server, base: string, customer: string;
const passwords = {
  customer: randomBytes(16).toString("hex"),
  admin: randomBytes(16).toString("hex"),
};
const delivery = {
  recipient: "Test Shopper",
  address: "10 Example Lane",
  city: "Demo City",
};
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  cookie = "",
  key?: string,
) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.getSetCookie()[0]?.split(";")[0] ?? "",
  };
}
async function login(role: "customer" | "admin") {
  const response = await request("/auth/login", "POST", {
    email: role === "customer" ? customerEmail : adminEmail,
    password: passwords[role],
  });
  expect(response.status).toBe(200);
  return response.cookie;
}
function count(
  table:
    "orders" | "order_items" | "payment_simulations" | "idempotency_records",
) {
  return db.prepare("SELECT COUNT(*) n FROM " + table).get()?.n;
}
function stock(id: number) {
  return Number(
    db.prepare("SELECT stock FROM products WHERE id=?").get(id)?.stock,
  );
}
async function add(id = 1, quantity = 1, cookie = customer) {
  const r = await request(
    "/cart/items",
    "POST",
    { productId: id, quantity },
    cookie,
  );
  expect(r.status).toBe(200);
  return cartSchema.parse(r.data);
}
async function purchase(
  quote: string,
  payment: "success" | "decline" = "success",
  key = randomUUID(),
  cookie = customer,
) {
  return request(
    "/checkout",
    "POST",
    { quote, payment, delivery },
    cookie,
    key,
  );
}
beforeEach(async () => {
  db = openDatabase("memory");
  seed(db, passwords);
  const { app } = createApp(db, () => "2026-01-15");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
  customer = await login("customer");
});
afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((e) => (e ? reject(e) : resolve())),
  );
  db.close();
});

describe("API and SQLite baseline", () => {
  it("INT-STORE-001 authenticates, rejects duplicates, validates input and invalidates logout", async () => {
    expect((await request("/health")).data).toEqual({ status: "ok" });
    const credentials = {
      email: "new@customer.test",
      password: passwords.customer,
    };
    expect(
      (await request("/auth/register", "POST", { email: credentials.email }))
        .status,
    ).toBe(400);
    const registered = await request("/auth/register", "POST", credentials);
    expect(registered.status).toBe(201);
    expect(registered.data.role).toBe("customer");
    expect(
      (
        await request("/auth/register", "POST", {
          ...credentials,
          email: credentials.email.toUpperCase(),
        })
      ).status,
    ).toBe(409);
    expect(
      (await request("/auth/me", "GET", undefined, registered.cookie)).data
        .email,
    ).toBe(credentials.email);
    expect(
      (await request("/auth/logout", "POST", undefined, registered.cookie))
        .status,
    ).toBe(200);
    expect(
      (await request("/auth/me", "GET", undefined, registered.cookie)).status,
    ).toBe(401);
    expect(
      (
        await request("/auth/login", "POST", {
          ...credentials,
          password: passwords.admin,
        })
      ).status,
    ).toBe(401);
  });
  it("INT-STORE-002 filters, sorts and pages deterministic products and returns empty matches", async () => {
    expect((await request("/categories")).data).toHaveLength(3);
    const r = catalogSchema.parse(
      (
        await request(
          "/products?q=keyboard&categoryId=1&minPrice=700000&maxPrice=800000&sort=price-desc&pageSize=2&page=2",
        )
      ).data,
    );
    expect(r.pagination).toEqual({ total: 6, page: 2, pageSize: 2, pages: 3 });
    expect(r.items.map((p) => p.price)).toEqual([755000, 737500]);
    expect((await request("/products?q=nothing-matches")).data.items).toEqual(
      [],
    );
    expect((await request("/products/11")).data.stock).toBe(0);
    expect((await request("/products/999")).status).toBe(404);
  });
  it("INT-STORE-003 uses server prices and enforces quantity, stock and removal", async () => {
    for (const quantity of [0, -1, 1.5, 11])
      expect(
        (
          await request(
            "/cart/items",
            "POST",
            { productId: 1, quantity },
            customer,
          )
        ).status,
      ).toBe(400);
    expect(
      (
        await request(
          "/cart/items",
          "POST",
          { productId: 11, quantity: 1 },
          customer,
        )
      ).status,
    ).toBe(409);
    expect((await add(1, 2)).subtotal).toBe(850000);
    expect(
      (await request("/cart/items/1", "PATCH", { quantity: 3 }, customer)).data
        .subtotal,
    ).toBe(1275000);
    expect(
      (
        await request(
          "/cart/items",
          "POST",
          { productId: 1, quantity: 8 },
          customer,
        )
      ).status,
    ).toBe(422);
    expect(
      (await request("/cart/items/1", "DELETE", undefined, customer)).data
        .total,
    ).toBe(0);
  });
  it("INT-STORE-004 rejects expired, unknown and below-minimum discounts; revalidates edited carts", async () => {
    await add(8);
    const apply = (code: string) =>
      request("/cart/coupon", "PUT", { code }, customer);
    for (const code of ["UNKNOWN", "ARCHIVE", "TAKE25"])
      expect((await apply(code)).status).toBe(422);
    await add(8);
    expect((await apply("take25")).data.discount).toBe(25000);
    const edited = await request(
      "/cart/items/8",
      "PATCH",
      { quantity: 1 },
      customer,
    );
    expect(edited.data.couponIssue).toMatch(/minimum/);
    expect((await purchase(edited.data.quote)).status).toBe(422);
    expect(
      (await request("/cart/coupon", "DELETE", undefined, customer)).data
        .coupon,
    ).toBeNull();
  });
  it("INT-STORE-005 commits snapshots and authoritative totals once across duplicate requests", async () => {
    const initial = stock(1);
    await add(1, 2);
    const cart = cartSchema.parse(
      (await request("/cart/coupon", "PUT", { code: "DESK10" }, customer)).data,
    );
    const key = randomUUID();
    const responses = await Promise.all([
      purchase(cart.quote, "success", key),
      purchase(cart.quote, "success", key),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(responses[0].data.id).toBe(responses[1].data.id);
    const order = orderSchema.parse(responses[0].data);
    expect(order).toMatchObject({
      subtotal: 850000,
      discount: 50000,
      shipping: 0,
      total: 800000,
      items: [{ productId: 1, quantity: 2, price: 425000 }],
    });
    expect(stock(1)).toBe(initial - 2);
    expect(count("orders")).toBe(1);
    expect(count("order_items")).toBe(1);
    expect(count("payment_simulations")).toBe(1);
    expect(count("idempotency_records")).toBe(1);
    expect(
      (await request("/orders", "GET", undefined, customer)).data.items[0].id,
    ).toBe(order.id);
    expect(
      (await request("/cart", "GET", undefined, customer)).data.items,
    ).toHaveLength(0);
    expect((await purchase(cart.quote, "decline", key)).status).toBe(409);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    expect(
      db
        .prepare(
          "SELECT sum(price*quantity) subtotal FROM order_items WHERE order_id=?",
        )
        .get(order.id)?.subtotal,
    ).toBe(order.subtotal);
  });
  it("INT-STORE-006 records a decline once while leaving stock and the cart intact", async () => {
    const cart = await add(),
      initial = stock(1),
      key = randomUUID();
    for (let attempt = 0; attempt < 2; attempt++)
      expect((await purchase(cart.quote, "decline", key)).status).toBe(402);
    expect(count("orders")).toBe(0);
    expect(count("order_items")).toBe(0);
    expect(count("payment_simulations")).toBe(1);
    expect(stock(1)).toBe(initial);
    expect(
      (await request("/cart", "GET", undefined, customer)).data.items[0]
        .quantity,
    ).toBe(1);
    expect(
      db
        .prepare("SELECT order_id,outcome,amount FROM payment_simulations")
        .get(),
    ).toEqual({ order_id: null, outcome: "decline", amount: cart.total });
  });
  it("INT-STORE-007 requires authentication, delivery and a current quote before committing", async () => {
    const cart = await add();
    expect((await request("/checkout", "POST", {})).status).toBe(401);
    const admin = await login("admin");
    expect(
      (await purchase(cart.quote, "success", randomUUID(), admin)).status,
    ).toBe(403);
    expect(
      (
        await request(
          "/checkout",
          "POST",
          {
            quote: cart.quote,
            payment: "success",
            delivery: { ...delivery, city: "" },
          },
          customer,
          randomUUID(),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await request(
          "/checkout",
          "POST",
          { quote: cart.quote, payment: "success", delivery },
          customer,
        )
      ).status,
    ).toBe(400);
    await add(2);
    expect((await purchase(cart.quote)).status).toBe(409);
    expect(count("orders")).toBe(0);
  });
  it("INT-STORE-008 enforces backend roles and ownership while allowing inventory and order administration", async () => {
    const admin = await login("admin");
    expect(
      (
        await request(
          "/admin/products/1/stock",
          "PATCH",
          { stock: 4 },
          customer,
        )
      ).status,
    ).toBe(403);
    expect(
      (await request("/admin/orders", "GET", undefined, customer)).status,
    ).toBe(403);
    expect(
      (await request("/admin/products/1/stock", "PATCH", { stock: -1 }, admin))
        .status,
    ).toBe(400);
    expect(
      (await request("/admin/products/1/stock", "PATCH", { stock: 4 }, admin))
        .data.stock,
    ).toBe(4);
    const order = await purchase((await add()).quote);
    expect(
      (await request("/orders/" + order.data.id, "GET", undefined, admin))
        .status,
    ).toBe(404);
    expect(
      (await request("/admin/orders", "GET", undefined, admin)).data.items[0]
        .id,
    ).toBe(order.data.id);
  });
  it("INT-STORE-009 allows only one buyer to purchase the last unit", async () => {
    const admin = await login("admin");
    await request("/admin/products/1/stock", "PATCH", { stock: 1 }, admin);
    const second = (
      await request("/auth/register", "POST", {
        email: "second@buyer.test",
        password: passwords.customer,
      })
    ).cookie;
    const firstCart = await add(),
      secondCart = await add(1, 1, second);
    const results = await Promise.all([
      purchase(firstCart.quote),
      purchase(secondCart.quote, "success", randomUUID(), second),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(stock(1)).toBe(0);
    expect(count("orders")).toBe(1);
  });
  it("INT-STORE-010 rolls back an interrupted multi-line order without losing stock or cart data", async () => {
    await add();
    const cart = await add(2),
      before = [stock(1), stock(2)];
    db.exec(
      "CREATE TRIGGER interrupt_order BEFORE INSERT ON order_items WHEN NEW.product_id=2 BEGIN SELECT RAISE(ABORT,'baseline write interruption'); END",
    );
    const result = await purchase(cart.quote);
    expect(result.status).toBe(500);
    expect(result.data.error.message).toBe("An internal error occurred.");
    expect([stock(1), stock(2)]).toEqual(before);
    expect(count("orders")).toBe(0);
    expect(count("order_items")).toBe(0);
    expect(count("idempotency_records")).toBe(0);
    expect(
      (await request("/cart", "GET", undefined, customer)).data.items,
    ).toHaveLength(2);
  });
  it("INT-STORE-011 seeds a second clean store identically and preserves an existing store on reseed", () => {
    const second = openDatabase("memory");
    try {
      seed(second, passwords);
      for (const table of ["categories", "products", "coupons"]) {
        const sql = "SELECT * FROM " + table + " ORDER BY rowid";
        expect(second.prepare(sql).all()).toEqual(db.prepare(sql).all());
      }
      expect(second.prepare("SELECT COUNT(*) n FROM products").get()?.n).toBe(
        96,
      );
      second.prepare("UPDATE products SET stock=0 WHERE id=1").run();
      expect(seed(second, passwords)).toBe(false);
      expect(
        second.prepare("SELECT stock FROM products WHERE id=1").get()?.stock,
      ).toBe(0);
    } finally {
      second.close();
    }
  });

  it("INT-STORE-012 scopes matching retry keys to separate buyers", async () => {
    const second = (
      await request("/auth/register", "POST", {
        email: "another@buyer.test",
        password: passwords.customer,
      })
    ).cookie;
    const key = randomUUID(),
      first = await add(),
      other = await add(1, 1, second);
    const a = await purchase(first.quote, "success", key),
      b = await purchase(other.quote, "success", key, second);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.data.id).not.toBe(b.data.id);
    expect(count("idempotency_records")).toBe(2);
  });
});
