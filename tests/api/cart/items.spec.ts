import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { checkError, addItem, getCart } from "../../helpers/api.ts";
import { cart } from "../../schemas/responses.ts";
import { newCustomer } from "../../data/shop.ts";

test(
  ...scenario(
    "API-CART-001",
    "Distinct cart lines use catalog prices",
    "CART-003 DATA-001",
    "One headphone and two notebooks cost Rp575,000 with free shipping.",
  ),
  async ({ customer }) => {
    await addItem(customer);
    const c = await addItem(customer, 8, 2);
    expect(c).toMatchObject({
      subtotal: 575000,
      discount: 0,
      shipping: 0,
      total: 575000,
    });
    expect(c.items.map((i) => [i.productId, i.price, i.quantity])).toEqual([
      [1, 425000, 1],
      [8, 75000, 2],
    ]);
  },
);

test(
  ...scenario(
    "API-CART-002",
    "A nonexistent product cannot create a line",
    "CART-003",
    "The request returns 404 and the cart stays empty.",
  ),
  async ({ customer }) => {
    await checkError(
      await customer.post("/api/cart/items", {
        data: { productId: 999, quantity: 1 },
      }),
      404,
      "PRODUCT_UNKNOWN",
    );
    expect((await getCart(customer)).items).toEqual([]);
  },
);

test(
  ...scenario(
    "API-CART-003",
    "Quantity validation rejects missing, zero, negative and fractional units",
    "CART-001",
    "Every invalid input returns VALIDATION and leaves quantities unchanged.",
  ),
  async ({ customer }) => {
    for (const quantity of [undefined, 0, -1, 1.5, 11])
      await checkError(
        await customer.post("/api/cart/items", {
          data: { productId: 1, quantity },
        }),
        400,
        "VALIDATION",
      );
    expect((await getCart(customer)).subtotal).toBe(0);
  },
);

test(
  ...scenario(
    "API-CART-004",
    "Cart increments enforce the maximum cumulatively",
    "CART-001",
    "A quantity of ten is valid, adding one more returns 422 and preserves ten.",
  ),
  async ({ customer }) => {
    await addItem(customer, 1, 9);
    const c = await addItem(customer);
    expect(c.items[0].quantity).toBe(10);
    await checkError(
      await customer.post("/api/cart/items", {
        data: { productId: 1, quantity: 1 },
      }),
      422,
      "QUANTITY_LIMIT",
    );
    expect((await getCart(customer)).items[0].quantity).toBe(10);
  },
);

test(
  ...scenario(
    "API-CART-005",
    "Available stock limits both add and replacement",
    "CART-002 DATA-002",
    "Two available units may be selected and three are rejected without a partial edit.",
  ),
  async ({ customer }) => {
    await addItem(customer, 7, 2);
    await checkError(
      await customer.patch("/api/cart/items/7", { data: { quantity: 3 } }),
      409,
      "STOCK_LOW",
    );
    await checkError(
      await customer.post("/api/cart/items", {
        data: { productId: 11, quantity: 1 },
      }),
      409,
      "STOCK_LOW",
    );
    expect((await getCart(customer)).items.map((i) => i.quantity)).toEqual([2]);
  },
);

test(
  ...scenario(
    "API-CART-006",
    "Replacing a quantity recalculates totals",
    "CART-001 CART-003 DATA-001",
    "Replacement sets three units and recalculates the authoritative subtotal.",
  ),
  async ({ customer }) => {
    await addItem(customer, 8, 2);
    const r = await customer.patch("/api/cart/items/8", {
      data: { quantity: 3 },
    });
    expect(r.status()).toBe(200);
    expect(cart.parse(await r.json())).toMatchObject({
      subtotal: 225000,
      total: 245000,
      items: [{ quantity: 3 }],
    });
  },
);

test(
  ...scenario(
    "API-CART-007",
    "Removing the last line clears coupon and shipping",
    "CART-003 DISC-002",
    "The now-empty cart contains no coupon, discount or charge.",
  ),
  async ({ customer }) => {
    await addItem(customer);
    expect(
      (
        await customer.put("/api/cart/coupon", { data: { code: "TAKE25" } })
      ).status(),
    ).toBe(200);
    expect((await customer.delete("/api/cart/items/1")).status()).toBe(200);
    expect(await getCart(customer)).toMatchObject({
      items: [],
      coupon: null,
      subtotal: 0,
      discount: 0,
      shipping: 0,
      total: 0,
    });
  },
);

test(
  ...scenario(
    "API-CART-008",
    "Customer cart modifications are owner scoped",
    "ORD-006 CART-003",
    "A second customer cannot modify the first customer's line through the cart route.",
  ),
  async ({ customer, request }) => {
    await addItem(customer);
    expect(
      (
        await request.post("/api/auth/register", { data: newCustomer() })
      ).status(),
    ).toBe(201);
    expect((await getCart(request)).items).toEqual([]);
    await checkError(
      await request.patch("/api/cart/items/1", { data: { quantity: 4 } }),
      404,
      "ITEM_UNKNOWN",
    );
    expect((await getCart(customer)).items[0].quantity).toBe(1);
  },
);

test(
  ...scenario(
    "API-DISC-001",
    "Applying an invalid coupon preserves an existing eligible code",
    "DISC-001 DISC-002",
    "Rejected unknown and expired codes leave the approved percentage discount in place.",
  ),
  async ({ customer }) => {
    await addItem(customer, 1, 2);
    const r = await customer.put("/api/cart/coupon", {
      data: { code: "desk10" },
    });
    expect(r.status()).toBe(200);
    for (const [code, error] of [
      ["UNKNOWN", "COUPON_UNKNOWN"],
      ["ARCHIVE", "COUPON_EXPIRED"],
    ])
      await checkError(
        await customer.put("/api/cart/coupon", { data: { code } }),
        422,
        error,
      );
    expect(await getCart(customer)).toMatchObject({
      coupon: "DESK10",
      discount: 50000,
      total: 800000,
    });
  },
);
