import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { buy, checkError } from "../../helpers/api.ts";
import { newCustomer } from "../../data/shop.ts";
import { available } from "../../database/verify.ts";

test(
  ...scenario(
    "API-AUTHZ-001",
    "Anonymous sessions cannot read protected resources",
    "AUTH-003 ORD-001 ORD-006",
    "Cart, orders, admin records and checkout require authentication.",
  ),
  async ({ request }) => {
    for (const path of ["/api/cart", "/api/orders", "/api/admin/orders"])
      await checkError(await request.get(path), 401, "AUTH_REQUIRED");
    await checkError(
      await request.post("/api/checkout", { data: {} }),
      401,
      "AUTH_REQUIRED",
    );
  },
);

test(
  ...scenario(
    "API-AUTHZ-002",
    "Customer cannot update inventory or list all orders",
    "AUTH-003 DATA-002",
    "Both admin operations return 403 and stock is unchanged.",
    "@smoke",
  ),
  async ({ customer, lab }) => {
    const before = available(lab.db, 1);
    await checkError(
      await customer.patch("/api/admin/products/1/stock", {
        data: { stock: 1 },
      }),
      403,
      "ADMIN_REQUIRED",
    );
    await checkError(
      await customer.get("/api/admin/orders"),
      403,
      "ADMIN_REQUIRED",
    );
    expect(available(lab.db, 1)).toBe(before);
  },
);

test(
  ...scenario(
    "API-AUTHZ-003",
    "Order detail and history are owner scoped",
    "ORD-006 DATA-003",
    "The owner sees the order while an independent customer sees empty history and a 404.",
  ),
  async ({ customer, request }) => {
    const o = await buy(customer);
    expect((await customer.get("/api/orders/" + o.id)).status()).toBe(200);
    expect(
      (
        await request.post("/api/auth/register", { data: newCustomer() })
      ).status(),
    ).toBe(201);
    await checkError(
      await request.get("/api/orders/" + o.id),
      404,
      "ORDER_UNKNOWN",
    );
    expect((await (await request.get("/api/orders")).json()).items).toEqual([]);
  },
);

test(
  ...scenario(
    "API-ADMIN-001",
    "Administrator can inspect all sales and manage inventory",
    "AUTH-003 DATA-002 DATA-003",
    "The admin listing contains the customer's purchase and an allowed stock update persists.",
  ),
  async ({ admin, customer, lab }) => {
    const o = await buy(customer);
    const list = await admin.get("/api/admin/orders");
    expect(list.status()).toBe(200);
    expect((await list.json()).items.map((r: { id: string }) => r.id)).toEqual([
      o.id,
    ]);
    const edit = await admin.patch("/api/admin/products/8/stock", {
      data: { stock: 9 },
    });
    expect(edit.status()).toBe(200);
    expect(available(lab.db, 8)).toBe(9);
  },
);

test(
  ...scenario(
    "API-ADMIN-002",
    "Invalid stock updates cannot persist",
    "DATA-002",
    "Below-zero and fractional stock values return validation errors without inventory changes.",
  ),
  async ({ admin, lab }) => {
    const before = available(lab.db, 8);
    for (const stock of [-1, 1.5])
      await checkError(
        await admin.patch("/api/admin/products/8/stock", { data: { stock } }),
        400,
        "VALIDATION",
      );
    expect(available(lab.db, 8)).toBe(before);
  },
);
