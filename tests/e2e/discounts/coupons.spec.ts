import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { CartPage } from "../../pages/store.ts";
import { addItem } from "../../helpers/api.ts";

test(
  ...scenario(
    "E2E-DISC-001",
    "Unknown and expired codes leave the original price",
    "DISC-001",
    "Each rejection explains its cause and leaves the total Rp445,000.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    for (const [code, msg] of [
      ["UNKNOWN", "not found"],
      ["ARCHIVE", "expired"],
    ]) {
      await cart.coupon(code);
      await expect(shopper.getByRole("alert")).toContainText(msg);
      await expect(cart.value("Total")).toContainText("445.000");
    }
  },
);

test(
  ...scenario(
    "E2E-DISC-002",
    "A fixed discount can be applied and removed",
    "DISC-002 DATA-001",
    "TAKE25 reduces total by Rp25,000 and removal restores the quote.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await cart.coupon("TAKE25");
    await expect(cart.value("Total")).toContainText("420.000");
    await shopper.getByRole("button", { name: "Remove code" }).click();
    await expect(cart.value("Total")).toContainText("445.000");
  },
);

test(
  ...scenario(
    "E2E-DISC-003",
    "Reducing eligible spend invalidates the applied discount",
    "DISC-002",
    "A cart below the minimum shows the reason and blocks checkout.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request, 8, 2);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await cart.coupon("TAKE25");
    await expect(cart.value("Total")).toContainText("145.000");
    await cart.step("Field Notebook", "Decrease").click();
    await expect(shopper.getByRole("alert")).toContainText("minimum");
    await expect(
      shopper.getByRole("link", { name: "Continue to checkout" }),
    ).toHaveCount(0);
  },
);

test(
  ...scenario(
    "E2E-DISC-004",
    "Office discount only applies to qualifying items",
    "DISC-002 DATA-001",
    "Electronics alone fail eligibility and adding a desk mat earns Rp24,750.",
  ),
  async ({ shopper }) => {
    await addItem(shopper.request);
    await shopper.goto("/cart");
    const cart = new CartPage(shopper);
    await cart.coupon("OFFICE15");
    await expect(shopper.getByRole("alert")).toContainText("minimum");
    await addItem(shopper.request, 7);
    await shopper.reload();
    await cart.coupon("OFFICE15");
    await expect(cart.value("Discount")).toContainText("24.750");
    await expect(cart.value("Total")).toContainText("565.250");
  },
);
