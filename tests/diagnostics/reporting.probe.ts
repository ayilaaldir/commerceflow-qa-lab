import { test, expect } from "../fixtures/store.ts";
test("DIAGNOSTIC ONLY - capture a catalog assertion failure", async ({
  page,
}) => {
  await page.goto("/shop");
  await expect(page.getByText("96 products", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Shop the catalog" }),
  ).toHaveText("Intentional runner diagnostic", { timeout: 500 });
});
