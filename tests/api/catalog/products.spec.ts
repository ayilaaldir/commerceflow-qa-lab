import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { checkError, products } from "../../helpers/api.ts";
import { product } from "../../schemas/responses.ts";
import { productNames } from "../../database/verify.ts";

test(
  ...scenario(
    "API-CAT-001",
    "Default catalog page obeys the response contract",
    "CAT-002",
    "The page contains 12 seed-ordered products and reports 96 total across eight pages.",
  ),
  async ({ request, lab }) => {
    const c = await products(request);
    expect(c.pagination).toEqual({
      page: 1,
      pageSize: 12,
      total: 96,
      pages: 8,
    });
    expect(c.items.map((p) => p.name)).toEqual(
      productNames(lab.db, "SELECT name FROM products ORDER BY id LIMIT 12"),
    );
  },
);

test(
  ...scenario(
    "API-CAT-002",
    "Product details match independent database fields",
    "CART-003 CAT-002",
    "Detail has the correct category, description, price and stock.",
  ),
  async ({ request, lab }) => {
    const r = await request.get("/api/products/1");
    expect(r.status()).toBe(200);
    expect(product.parse(await r.json())).toMatchObject(
      lab.db
        .prepare(
          "SELECT name,price,stock,description,category_id categoryId FROM products WHERE id=1",
        )
        .get()!,
    );
    expect(r.headers()["cache-control"]).toBe("no-store");
  },
);

test(
  ...scenario(
    "API-CAT-003",
    "Unknown product has a structured 404",
    "CAT-001",
    "An unknown product returns PRODUCT_UNKNOWN.",
  ),
  async ({ request }) => {
    await checkError(
      await request.get("/api/products/9999"),
      404,
      "PRODUCT_UNKNOWN",
    );
  },
);

test(
  ...scenario(
    "API-CAT-004",
    "Text search matches description and ignores case",
    "CAT-001",
    "The uppercase description term matches every folding-headband edition and unrelated terms yield no items.",
  ),
  async ({ request, lab }) => {
    const c = await products(request, "?q=FOLDING");
    expect(c.items.map((p) => p.name)).toEqual(
      productNames(
        lab.db,
        "SELECT name FROM products WHERE description LIKE '%folding%' ORDER BY id",
      ),
    );
    expect(c.pagination.total).toBe(8);
    expect((await products(request, "?q=no-such-merchandise")).items).toEqual(
      [],
    );
  },
);

test(
  ...scenario(
    "API-CAT-005",
    "Category and price bounds compose",
    "CAT-002",
    "Every returned name satisfies the category and inclusive price bounds.",
  ),
  async ({ request, lab }) => {
    const c = await products(
      request,
      "?categoryId=2&minPrice=75000&maxPrice=100000",
    );
    expect(c.items.map((p) => p.name)).toEqual(
      productNames(
        lab.db,
        "SELECT name FROM products WHERE category_id=2 AND price BETWEEN 75000 AND 100000 ORDER BY id",
      ),
    );
    expect(c.items.length).toBeGreaterThan(1);
  },
);

test(
  ...scenario(
    "API-CAT-006",
    "Price sorting and pagination retain stable ties",
    "CAT-002",
    "The second page agrees with SQL for both sort directions.",
  ),
  async ({ request, lab }) => {
    for (const [sort, direction] of [
      ["price-asc", "ASC"],
      ["price-desc", "DESC"],
    ]) {
      const c = await products(request, "?sort=" + sort + "&pageSize=5&page=2");
      expect(c.items.map((p) => p.name)).toEqual(
        productNames(
          lab.db,
          "SELECT name FROM products ORDER BY price " +
            direction +
            ",id LIMIT 5 OFFSET 5",
        ),
      );
      expect(c.pagination.page).toBe(2);
    }
  },
);

test(
  ...scenario(
    "API-CAT-007",
    "Invalid pagination and price range return validation errors",
    "CAT-002",
    "Page zero, an oversized page and inverted bounds are rejected.",
  ),
  async ({ request }) => {
    for (const suffix of ["page=0", "pageSize=101"])
      await checkError(
        await request.get("/api/products?" + suffix),
        400,
        "VALIDATION",
      );
    await checkError(
      await request.get("/api/products?minPrice=200&maxPrice=100"),
      400,
      "PRICE_RANGE",
    );
  },
);
