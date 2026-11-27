import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { CheckoutPage } from "../../pages/store.ts";
import { delivery } from "../../data/shop.ts";
import { addItem, getCart } from "../../helpers/api.ts";
import {
  available,
  orderCount,
  verifyIntegrity,
} from "../../database/verify.ts";

test(
  ...scenario(
    "E2E-ORD-002",
    "Checkout with an empty cart returns to product discovery",
    "ORD-001",
    "No submit action is offered and no order is created.",
  ),
  async ({ shopper, lab }) => {
    await shopper.goto("/checkout");
    await expect(
      shopper.getByRole("heading", { name: "Your cart is empty" }),
    ).toBeVisible();
    await shopper.getByRole("link", { name: "Browse products" }).click();
    await expect(shopper).toHaveURL(/\/shop$/);
    expect(orderCount(lab.db)).toBe(0);
  },
);

test(
  ...scenario(
    "E2E-ORD-003",
    "Delivery fields are required and have meaningful minimum lengths",
    "ORD-001",
    "Missing or too-short recipient blocks review without creating an order.",
  ),
  async ({ shopper, lab }) => {
    await addItem(shopper.request);
    await shopper.goto("/checkout");
    const button = shopper.getByRole("button", { name: "Review order" });
    await button.click();
    await expect(shopper.getByLabel("Recipient name")).toBeFocused();
    await new CheckoutPage(shopper).fill({ ...delivery, recipient: "Q" });
    await button.click();
    expect(
      await shopper
        .getByLabel("Recipient name")
        .evaluate((e) => (e as HTMLInputElement).validity.tooShort),
    ).toBe(true);
    await expect(
      shopper.getByRole("button", { name: "Place simulated order" }),
    ).toHaveCount(0);
    expect(orderCount(lab.db)).toBe(0);
  },
);

test(
  ...scenario(
    "E2E-ORD-004",
    "A decline preserves the cart and permits a subsequent approval",
    "ORD-002 ORD-003 DATA-002",
    "Declining keeps both stock and cart, then approval records exactly one order.",
    "@smoke @db",
  ),
  async ({ shopper, lab }) => {
    const before = available(lab.db, 8);
    await addItem(shopper.request, 8);
    await shopper.goto("/checkout");
    const checkout = new CheckoutPage(shopper);
    await checkout.fill();
    await checkout.place("decline");
    await expect(shopper.getByRole("alert")).toContainText("declined");
    expect((await getCart(shopper.request)).items[0].quantity).toBe(1);
    expect(orderCount(lab.db)).toBe(0);
    expect(available(lab.db, 8)).toBe(before);
    await checkout.place("success");
    await expect(
      shopper.getByRole("heading", { name: "Order confirmed" }),
    ).toBeVisible();
    expect(orderCount(lab.db)).toBe(1);
    expect(available(lab.db, 8)).toBe(before - 1);
    verifyIntegrity(lab.db);
  },
);

test(
  ...scenario(
    "E2E-ORD-005",
    "Review can be edited before the order is placed",
    "ORD-001 DATA-003",
    "The final receipt contains the revised fictional city and the reviewed total.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request, 8);
    await shopper.goto("/checkout");
    const checkout = new CheckoutPage(shopper);
    await checkout.fill();
    await shopper.getByRole("button", { name: "Review order" }).click();
    await shopper
      .getByRole("button", { name: "Edit delivery or payment" })
      .click();
    await shopper.getByLabel("City", { exact: true }).fill("Revised City");
    await checkout.place("success");
    await expect(
      shopper.getByRole("heading", { name: "Order confirmed" }),
    ).toBeVisible();
    await expect(shopper.getByText(/Revised City/)).toBeVisible();
    await expect(shopper.getByRole("definition").last()).toContainText(
      "95.000",
    );
  },
);
