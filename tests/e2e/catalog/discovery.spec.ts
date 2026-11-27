import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { CatalogPage } from "../../pages/store.ts";
import { productNames } from "../../database/verify.ts";
import { headphones } from "../../data/shop.ts";

test(
  ...scenario(
    "E2E-CAT-001",
    "Featured products match the first seed page",
    "CAT-002",
    "Twelve products are listed in seed order and the catalog reports 96.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    await expect(new CatalogPage(page).names).toHaveText(
      productNames(lab.db, "SELECT name FROM products ORDER BY id LIMIT 12"),
    );
    await expect(page.getByText("96 products", { exact: true })).toBeVisible();
  },
);

test(
  ...scenario(
    "E2E-CAT-002",
    "Product detail reflects the selected catalog item",
    "CAT-001 CART-003",
    "The selected item shows its stored price, description and availability.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    await new CatalogPage(page).detail(headphones.name);
    const row = lab.db
      .prepare("SELECT description,stock FROM products WHERE id=1")
      .get()!;
    await expect(
      page.getByRole("heading", { name: headphones.name }),
    ).toBeVisible();
    await expect(page.getByText(String(row.description))).toBeVisible();
    await expect(page.getByText(/425\.000/)).toBeVisible();
    await expect(
      page.getByText(String(row.stock) + " available", { exact: false }),
    ).toBeVisible();
  },
);

test(
  ...scenario(
    "E2E-CAT-003",
    "Search finds every keyboard edition",
    "CAT-001",
    "All eight matching names agree with the seed query.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    const catalog = new CatalogPage(page);
    await catalog.search("keyboard");
    await expect(catalog.names).toHaveText(
      productNames(
        lab.db,
        "SELECT name FROM products WHERE name LIKE '%Keyboard%' ORDER BY id",
      ),
    );
  },
);

test(
  ...scenario(
    "E2E-CAT-004",
    "An empty search can be cleared",
    "CAT-001",
    "No matches are shown until clearing restores the first page.",
  ),
  async ({ page }) => {
    await page.goto("/shop");
    const catalog = new CatalogPage(page);
    await catalog.search("nonexistent fixture");
    await expect(
      page.getByRole("heading", { name: "No products found" }),
    ).toBeVisible();
    await expect(catalog.names).toHaveCount(0);
    await page
      .getByRole("button", { name: "Clear search and filters" })
      .click();
    await expect(catalog.names).toHaveCount(12);
  },
);

test(
  ...scenario(
    "E2E-CAT-005",
    "Office category excludes other merchandise",
    "CAT-002",
    "The visible first page matches Office product IDs in order.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    await page.getByRole("button", { name: "Office", exact: true }).click();
    await expect(new CatalogPage(page).names).toHaveText(
      productNames(
        lab.db,
        "SELECT name FROM products WHERE category_id=2 ORDER BY id LIMIT 12",
      ),
    );
  },
);

test(
  ...scenario(
    "E2E-CAT-006",
    "Inclusive price filters accept an exact price boundary",
    "CAT-002",
    "Only products priced at exactly Rp425,000 remain.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    const catalog = new CatalogPage(page);
    await catalog.prices(425000, 425000);
    await expect(catalog.names).toHaveText(
      productNames(
        lab.db,
        "SELECT name FROM products WHERE price=425000 ORDER BY id",
      ),
    );
  },
);

test(
  ...scenario(
    "E2E-CAT-007",
    "Both price sort directions have stable ties",
    "CAT-002",
    "The cheapest and most expensive pages match independent SQL ordering.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    for (const [option, order] of [
      ["price-asc", "ASC"],
      ["price-desc", "DESC"],
    ]) {
      await page.getByLabel("Sort products").selectOption(option);
      await expect(new CatalogPage(page).names).toHaveText(
        productNames(
          lab.db,
          "SELECT name FROM products ORDER BY price " + order + ",id LIMIT 12",
        ),
      );
    }
  },
);

test(
  ...scenario(
    "E2E-CAT-008",
    "Pagination changes the product set and returns to the first page",
    "CAT-002",
    "Page two has the second twelve IDs and previous restores page one.",
  ),
  async ({ page, lab }) => {
    await page.goto("/shop");
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(new CatalogPage(page).names).toHaveText(
      productNames(
        lab.db,
        "SELECT name FROM products ORDER BY id LIMIT 12 OFFSET 12",
      ),
    );
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(new CatalogPage(page).names.first()).toHaveText(
      headphones.name,
    );
  },
);

test(
  ...scenario(
    "E2E-CAT-009",
    "Sold-out product cannot be added",
    "CART-002",
    "The zero-stock detail disables adding to cart.",
  ),
  async ({ shopper }) => {
    await shopper.goto("/products/11");
    await expect(shopper.getByText("Out of stock")).toBeVisible();
    await expect(
      shopper.getByRole("button", { name: /Add .* to cart/ }),
    ).toBeDisabled();
    expect(
      (await (await shopper.request.get("/api/cart")).json()).items,
    ).toEqual([]);
  },
);
