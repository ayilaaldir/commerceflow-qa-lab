import type { Page } from "@playwright/test";
import { delivery } from "../data/shop.ts";
export class AccountPage {
  page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async submit(email: string, password: string, register = false) {
    await this.page.getByLabel("Synthetic email").fill(email);
    await this.page.getByLabel("Lab password").fill(password);
    await this.page
      .getByRole("button", {
        name: register ? "Create account" : "Sign in",
        exact: true,
      })
      .click();
  }
}
export class CatalogPage {
  page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  get names() {
    return this.page.getByRole("article").getByRole("heading");
  }
  async search(text: string) {
    const box = this.page.getByLabel("Search products");
    await box.fill(text);
    await box.press("Enter");
  }
  async prices(min: number, max: number) {
    await this.page.getByRole("button", { name: "Price filters" }).click();
    await this.page.getByLabel("Minimum price (Rp)").fill(String(min));
    await this.page.getByLabel("Maximum price (Rp)").fill(String(max));
    await this.page.getByRole("button", { name: "Apply filters" }).click();
  }
  async detail(name: string) {
    await this.page
      .getByRole("link", { name: "View " + name, exact: true })
      .click();
  }
}
export class CartPage {
  page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async coupon(code: string) {
    await this.page.getByLabel("Discount code").fill(code);
    await this.page.getByRole("button", { name: "Apply code" }).click();
  }
  quantity(name: string) {
    return this.page.getByLabel(name + " quantity", { exact: true });
  }
  step(name: string, direction: "Increase" | "Decrease") {
    return this.page.getByRole("button", {
      name: direction + " " + name + " quantity",
      exact: true,
    });
  }
  value(label: string) {
    return this.page
      .getByRole("term")
      .filter({ hasText: new RegExp("^" + label + "$") })
      .locator("+ dd");
  }
}
export class CheckoutPage {
  page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async fill(info = delivery) {
    await this.page.getByLabel("Recipient name").fill(info.recipient);
    await this.page.getByLabel("Street address").fill(info.address);
    await this.page.getByLabel("City", { exact: true }).fill(info.city);
  }
  async place(outcome: "success" | "decline") {
    await this.page.getByLabel("Simulated payment").selectOption(outcome);
    await this.page.getByRole("button", { name: "Review order" }).click();
    await this.page
      .getByRole("button", { name: "Place simulated order" })
      .click();
  }
}
export class InventoryPage {
  page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async setStock(name: string, value: number) {
    const row = this.page
      .getByRole("row")
      .filter({ has: this.page.getByRole("rowheader", { name, exact: true }) });
    await row.getByRole("spinbutton").fill(String(value));
    await row.getByRole("button", { name: "Save" }).click();
  }
}
