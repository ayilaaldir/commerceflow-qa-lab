import {
  AccountPage,
  CatalogPage,
  CartPage,
  CheckoutPage,
} from "../../pages/store.ts";
import { verifyIntegrity } from "../../database/verify.ts";
import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { customerEmail } from "../../../apps/api/src/seed.ts";
test(
  ...scenario(
    "E2E-ORD-001",
    "Customer purchases two headphones and finds the receipt in history",
    "AUTH-001 CART-003 DISC-002 ORD-002 ORD-006 DATA-001 DATA-003",
    "The receipt, owned API order and stored line agree on two units and Rp800,000.",
    "@smoke @db",
  ),
  async ({ page, lab }) => {
    const before = lab.db
      .prepare("SELECT id,name,price,stock FROM products WHERE id=1")
      .get()!;
    expect(before.price).toBe(425000);
    await page.goto("/login");
    await new AccountPage(page).submit(customerEmail, lab.passwords.customer);
    await page.getByRole("button", { name: "Sign out" }).waitFor();
    await new CatalogPage(page).detail("Arc Wireless Headphones");
    await page
      .getByRole("button", { name: "Add Arc Wireless Headphones to cart" })
      .click();
    await expect(page.getByRole("status")).toHaveText("Added to cart");
    await page.getByRole("link", { name: "View cart" }).click();
    await page
      .getByRole("button", {
        name: "Increase Arc Wireless Headphones quantity",
      })
      .click();
    const cart = new CartPage(page);
    await expect(cart.value("Subtotal")).toContainText(
      (Number(before.price) * 2).toLocaleString("id-ID"),
    );
    await cart.coupon("DESK10");
    await page.getByRole("button", { name: "Remove code" }).waitFor();
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    const checkout = new CheckoutPage(page);
    await checkout.fill();
    await checkout.place("success");
    await expect(
      page.getByRole("heading", { name: "Order confirmed" }),
    ).toBeVisible();
    const id = new URL(page.url()).pathname.split("/").pop()!;
    await expect(page.getByText(/800\.000/)).toBeVisible();
    await page.getByRole("link", { name: "View order history" }).click();
    await page.getByRole("link", { name: "Order " + id.slice(0, 8) }).click();
    await expect(
      page.getByRole("heading", { name: "Order details" }),
    ).toBeVisible();
    const response = await page.request.get("/api/orders/" + id);
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      id,
      subtotal: Number(before.price) * 2,
      discount: 50000,
      shipping: 0,
      total: 800000,
      items: [{ productId: 1, quantity: 2, price: 425000 }],
    });
    expect(
      lab.db.prepare("SELECT stock FROM products WHERE id=1").get()?.stock,
    ).toBe(Number(before.stock) - 2);
    expect(
      lab.db
        .prepare(
          "SELECT o.total,i.quantity,i.price,u.email FROM orders o JOIN order_items i ON i.order_id=o.id JOIN users u ON u.id=o.user_id WHERE o.id=?",
        )
        .get(id),
    ).toEqual({
      total: 800000,
      quantity: 2,
      price: 425000,
      email: customerEmail,
    });
    verifyIntegrity(lab.db);
  },
);
