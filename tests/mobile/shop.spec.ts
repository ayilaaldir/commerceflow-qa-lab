import { test, expect } from "../fixtures/store.ts";
import { scenario } from "../metadata/case.ts";
import { CartPage, CatalogPage, CheckoutPage } from "../pages/store.ts";
import { headphones } from "../data/shop.ts";

test(
  ...scenario(
    "MOB-SHOP-001",
    "Complete a purchase using the narrow touch layout",
    "CAT-001 CART-003 ORD-001 ORD-002",
    "Navigation, search, quantity, delivery and confirmation work within the emulated viewport.",
  ),
  async ({ shopper }, info) => {
    const widths: { page: string; layout: number; content: number }[] = [];
    async function fits(page: string) {
      const measured = await shopper.evaluate(() => ({
        layout: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      widths.push({ page, ...measured });
      expect(measured.layout).toBe(shopper.viewportSize()!.width);
      expect(measured.content, page + " horizontal bounds").toBeLessThanOrEqual(
        measured.layout,
      );
    }
    let phase = "navigation";
    try {
      await shopper.goto("/");
      await shopper
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: "Shop" })
        .tap();
      await expect(shopper).toHaveURL(/\/shop$/);
      phase = "search";
      const catalog = new CatalogPage(shopper);
      await catalog.search(headphones.name);
      await expect(catalog.names).toHaveCount(8);
      phase = "detail";
      await catalog.detail(headphones.name);
      await expect(shopper).toHaveURL(
        new URL("/products/" + headphones.id, shopper.url()).href,
      );
      await expect(
        shopper.getByRole("heading", {
          name: headphones.name,
          level: 1,
          exact: true,
        }),
      ).toBeVisible();
      await fits("detail");
      await shopper
        .getByRole("button", { name: "Add " + headphones.name + " to cart" })
        .tap();
      phase = "cart";
      await shopper.getByRole("link", { name: "View cart" }).tap();
      const cart = new CartPage(shopper);
      await cart.step(headphones.name, "Increase").tap();
      await expect(cart.value("Total")).toContainText("850.000");
      await fits("cart");
      phase = "checkout";
      await shopper.getByRole("link", { name: "Continue to checkout" }).tap();
      const checkout = new CheckoutPage(shopper);
      await checkout.fill();
      await fits("checkout");
      await checkout.place("success");
      phase = "confirmation";
      await expect(
        shopper.getByRole("heading", { name: "Order confirmed" }),
      ).toBeVisible();
      await fits("confirmation");
      await info.attach("confirmed-layout", {
        body: await shopper.screenshot(),
        contentType: "image/png",
      });
      info.annotations.push({
        type: "observation",
        description: JSON.stringify({ touch: true, widths }),
      });
    } catch (error) {
      const measured = widths.at(-1);
      const bounds =
        measured?.page === phase
          ? " (" + measured.content + "/" + measured.layout + " CSS px)"
          : "";
      console.error(
        "Mobile checkout failure [" + info.project.name + "] at " + phase + bounds,
      );
      throw error;
    }
  },
);
