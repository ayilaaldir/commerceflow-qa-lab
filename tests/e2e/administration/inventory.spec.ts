import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { InventoryPage, AccountPage } from "../../pages/store.ts";
import { adminEmail } from "../../../apps/api/src/seed.ts";
import { authenticate } from "../../fixtures/store.ts";
import { headphones } from "../../data/shop.ts";
import { available } from "../../database/verify.ts";

test(
  ...scenario(
    "E2E-ADMIN-001",
    "Administrator updates stock and storefront availability",
    "AUTH-003 CART-002 DATA-002",
    "A zero-stock update disables purchasing on the product page.",
  ),
  async ({ page, lab }) => {
    await page.goto("/admin");
    await new AccountPage(page).submit(adminEmail, lab.passwords.admin);
    await expect(
      page.getByRole("heading", { name: "Inventory" }),
    ).toBeVisible();
    await new InventoryPage(page).setStock(headphones.name, 0);
    await expect.poll(() => available(lab.db, 1)).toBe(0);
    await page.goto("/products/1");
    await expect(page.getByText("Out of stock")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Add .* to cart/ }),
    ).toBeDisabled();
  },
);

test(
  ...scenario(
    "E2E-ADMIN-002",
    "Negative inventory is rejected at the form",
    "DATA-002",
    "An invalid stock value remains unsaved and the database retains its original stock.",
  ),
  async ({ page, lab }) => {
    await authenticate(page.request, lab, "admin");
    await page.goto("/admin");
    const before = available(lab.db, 1);
    await new InventoryPage(page).setStock(headphones.name, -1);
    const input = page.getByLabel("Stock for " + headphones.name, {
      exact: true,
    });
    expect(
      await input.evaluate(
        (e) => (e as HTMLInputElement).validity.rangeUnderflow,
      ),
    ).toBe(true);
    expect(available(lab.db, 1)).toBe(before);
  },
);

test(
  ...scenario(
    "E2E-ADMIN-003",
    "Customer is stopped at the inventory route",
    "AUTH-003",
    "The access message replaces inventory editing controls.",
  ),
  async ({ shopper }) => {
    await shopper.goto("/admin");
    await expect(
      shopper.getByRole("heading", { name: "Administrator access required" }),
    ).toBeVisible();
    await expect(shopper.getByRole("spinbutton")).toHaveCount(0);
  },
);
