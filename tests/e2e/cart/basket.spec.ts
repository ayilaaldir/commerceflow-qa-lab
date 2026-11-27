import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { headphones, notebook } from "../../data/shop.ts";
import { CartPage } from "../../pages/store.ts";
import { addItem } from "../../helpers/api.ts";

test(
  ...scenario(
    "E2E-CART-001",
    "Adding two products and repeating one merges the line",
    "CART-001 CART-003",
    "The basket holds two headphone units and one notebook with subtotal Rp925,000.",
  ),
  async ({ shopper }) => {
    await shopper.goto("/shop");
    for (const [name, count] of [
      [headphones.name, 1],
      [headphones.name, 2],
      [notebook.name, 3],
    ] as const) {
      await shopper
        .getByRole("button", { name: "Add " + name + " to cart", exact: true })
        .click();
      await expect(
        shopper.getByRole("link", { name: "Cart, " + count + " items" }),
      ).toBeVisible();
    }
    await shopper.getByRole("link", { name: "Cart, 3 items" }).click();
    const cart = new CartPage(shopper);
    await expect(cart.quantity(headphones.name)).toHaveText("2");
    await expect(cart.quantity(notebook.name)).toHaveText("1");
    await expect(cart.value("Subtotal")).toContainText("925.000");
  },
);

test(
  ...scenario(
    "E2E-CART-002",
    "Quantity changes reprice shipping and survive a refresh",
    "CART-001 CART-003 DATA-001",
    "Two units qualify for free shipping and decreasing restores the single-unit total.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await cart.step(headphones.name, "Increase").click();
    await expect(cart.value("Shipping")).toHaveText("Free");
    await cart.step(headphones.name, "Decrease").click();
    await expect(cart.value("Total")).toContainText("445.000");
    await shopper.reload();
    await expect(cart.quantity(headphones.name)).toHaveText("1");
    await expect(cart.step(headphones.name, "Decrease")).toBeDisabled();
  },
);

test(
  ...scenario(
    "E2E-CART-003",
    "Removing the last line clears the cart",
    "CART-003 DATA-001",
    "Empty cart navigation appears and the authenticated cart total becomes zero.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request);
    await shopper.goto("/cart");
    await shopper
      .getByRole("button", { name: "Remove " + headphones.name, exact: true })
      .click();
    await expect(
      shopper.getByRole("heading", { name: "Your cart is empty" }),
    ).toBeVisible();
    expect((await (await shopper.request.get("/api/cart")).json()).total).toBe(
      0,
    );
  },
);

test(
  ...scenario(
    "E2E-CART-004",
    "The stock boundary disables further quantity increases",
    "CART-002",
    "A two-unit product cannot be incremented above its stock.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request, 7, 2);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await expect(cart.quantity("Plane Desk Mat")).toHaveText("2");
    await expect(cart.step("Plane Desk Mat", "Increase")).toBeDisabled();
  },
);

test(
  ...scenario(
    "E2E-CART-005",
    "The ten-unit policy applies to well-stocked products",
    "CART-001",
    "Increase is disabled at ten and enabled again at nine.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request, 1, 10);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await expect(cart.step(headphones.name, "Increase")).toBeDisabled();
    await cart.step(headphones.name, "Decrease").click();
    await expect(cart.quantity(headphones.name)).toHaveText("9");
    await expect(cart.step(headphones.name, "Increase")).toBeEnabled();
  },
);
