import AxeBuilder from "@axe-core/playwright";
import { test, expect, authenticate } from "../fixtures/store.ts";
import { scenario } from "../metadata/case.ts";
import { addItem } from "../helpers/api.ts";
import { CheckoutPage } from "../pages/store.ts";
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];
const pages = [
  ["LOGIN", "/login", "Sign in", "AUTH-001"],
  ["CATALOG", "/shop", "Shop the catalog", "CAT-001"],
  ["DETAIL", "/products/1", "Arc Wireless Headphones", "CAT-001"],
  ["CART", "/cart", "Shopping cart", "CART-003"],
  ["CHECKOUT", "/checkout", "Checkout", "ORD-001"],
  ["RECEIPT", "/checkout", "Order confirmed", "ORD-002"],
  ["ADMIN", "/admin", "Inventory", "DATA-002"],
] as const;
for (const [name, path, heading, context] of pages) {
  test(
    ...scenario(
      "A11Y-" + name + "-001",
      "Audit " + name.toLowerCase() + " with axe and semantic controls",
      context,
      "The populated route exposes a main heading and no violations of the selected WCAG A/AA or best-practice rules.",
      "@accessibility",
    ),
    async ({ page, lab }, info) => {
      if (["CART", "CHECKOUT", "RECEIPT", "ADMIN"].includes(name)) {
        await authenticate(
          page.request,
          lab,
          name === "ADMIN" ? "admin" : "customer",
        );
        if (name !== "ADMIN") await addItem(page.request);
      }
      await page.goto(path);
      if (name === "RECEIPT") {
        const checkout = new CheckoutPage(page);
        await checkout.fill();
        await checkout.place("success");
      }
      await expect(
        page
          .getByRole("main")
          .getByRole("heading", { name: heading, exact: true, level: 1 }),
      ).toBeVisible();
      if (name === "CATALOG")
        await expect(page.getByRole("article")).toHaveCount(12);
      if (name === "ADMIN")
        await expect(page.getByRole("rowheader")).toHaveCount(12);
      if (name === "LOGIN") {
        await page.keyboard.press("Tab");
        const skip = page.getByRole("link", { name: "Skip to content" });
        await expect(skip).toBeFocused();
        const outline = await skip.evaluate(
          (e) => getComputedStyle(e).outlineStyle,
        );
        expect(outline).not.toBe("none");
        await page.keyboard.press("Enter");
        await page
          .getByRole("button", { name: "Sign in", exact: true })
          .press("Enter");
        const email = page.getByLabel("Synthetic email");
        await expect(email).toBeFocused();
        expect(
          await email.evaluate(
            (el) => (el as HTMLInputElement).validity.valueMissing,
          ),
        ).toBe(true);
      }
      const audit = await new AxeBuilder({ page }).withTags(tags).analyze();
      const violations = audit.violations.map((rule) => ({
        rule: rule.id,
        impact: rule.impact,
        nodes: rule.nodes.map((n) => n.target),
        description: rule.help,
      }));
      const observation = {
        page: name,
        axe: audit.testEngine.version,
        tags,
        violations,
        incomplete: audit.incomplete.map((r) => r.id),
        passedRules: audit.passes.length,
      };
      info.annotations.push({
        type: "observation",
        description: JSON.stringify(observation),
      });
      await info.attach("accessibility-findings", {
        body: JSON.stringify(observation, null, 2),
        contentType: "application/json",
      });
      expect(violations, "Accessibility findings on " + name).toEqual([]);
    },
  );
}
