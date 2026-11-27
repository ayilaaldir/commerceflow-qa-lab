import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { AccountPage } from "../../pages/store.ts";
import { newCustomer } from "../../data/shop.ts";
import { customerEmail } from "../../../apps/api/src/seed.ts";

test(
  ...scenario(
    "E2E-AUTH-001",
    "Sign in and return to the requested cart",
    "AUTH-001",
    "A signed-out visitor returns to their empty cart as the seeded customer.",
    "@smoke",
  ),
  async ({ page, lab }) => {
    await page.goto("/cart");
    await expect(page).toHaveURL(/\/login$/);
    await new AccountPage(page).submit(customerEmail, lab.passwords.customer);
    await expect(
      page.getByRole("heading", { name: "Your cart is empty" }),
    ).toBeVisible();
    expect((await (await page.request.get("/api/auth/me")).json()).email).toBe(
      customerEmail,
    );
  },
);

test(
  ...scenario(
    "E2E-AUTH-002",
    "Invalid password leaves the visitor signed out",
    "AUTH-001",
    "The error is visible and the session endpoint denies access.",
  ),
  async ({ page }) => {
    await page.goto("/login");
    await new AccountPage(page).submit(customerEmail, newCustomer().password);
    await expect(page.getByRole("alert")).toContainText(
      "Email or password is incorrect",
    );
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  },
);

test(
  ...scenario(
    "E2E-AUTH-003",
    "Unknown synthetic user cannot sign in",
    "AUTH-001",
    "Unknown account stays on the login form without a session.",
  ),
  async ({ page }) => {
    const user = newCustomer();
    await page.goto("/login");
    await new AccountPage(page).submit(user.email, user.password);
    await expect(page.getByRole("alert")).toContainText(
      "Email or password is incorrect",
    );
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  },
);

test(
  ...scenario(
    "E2E-AUTH-004",
    "Required credentials block an empty submission",
    "AUTH-001",
    "The browser focuses the missing email and the visitor remains anonymous.",
  ),
  async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByLabel("Synthetic email")).toBeFocused();
    expect(
      await page
        .getByLabel("Synthetic email")
        .evaluate((el) => (el as HTMLInputElement).validity.valueMissing),
    ).toBe(true);
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  },
);

test(
  ...scenario(
    "E2E-AUTH-005",
    "Registration creates an authenticated customer",
    "AUTH-001 AUTH-002",
    "The signed-in account matches the newly registered synthetic identity.",
  ),
  async ({ page }) => {
    const user = newCustomer();
    await page.goto("/register");
    await new AccountPage(page).submit(user.email, user.password, true);
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    expect(await (await page.request.get("/api/auth/me")).json()).toMatchObject(
      { email: user.email, role: "customer" },
    );
  },
);

test(
  ...scenario(
    "E2E-AUTH-006",
    "Duplicate registration preserves the original account",
    "AUTH-002",
    "The duplicate email message appears and there are still two users.",
  ),
  async ({ page, lab }) => {
    await page.goto("/register");
    await new AccountPage(page).submit(
      customerEmail,
      newCustomer().password,
      true,
    );
    await expect(page.getByRole("alert")).toContainText("already registered");
    expect(lab.db.prepare("SELECT COUNT(*) n FROM users").get()?.n).toBe(2);
  },
);

test(
  ...scenario(
    "E2E-AUTH-007",
    "Malformed email is rejected by the registration form",
    "AUTH-002",
    "The native email constraint stops registration and leaves user count unchanged.",
  ),
  async ({ page, lab }) => {
    await page.goto("/register");
    await new AccountPage(page).submit("invalid", newCustomer().password, true);
    expect(
      await page
        .getByLabel("Synthetic email")
        .evaluate((el) => (el as HTMLInputElement).validity.typeMismatch),
    ).toBe(true);
    expect(lab.db.prepare("SELECT COUNT(*) n FROM users").get()?.n).toBe(2);
  },
);

test(
  ...scenario(
    "E2E-AUTH-008",
    "Signing out closes access to order history",
    "AUTH-001 ORD-006",
    "Revisiting order history returns to sign-in after logout.",
  ),
  async ({ shopper }) => {
    await shopper.goto("/orders");
    await expect(
      shopper.getByRole("heading", { name: "No orders yet" }),
    ).toBeVisible();
    await shopper.getByRole("button", { name: "Sign out" }).click();
    await expect(shopper.getByRole("link", { name: "Sign in" })).toBeVisible();
    await shopper.goto("/orders");
    await expect(shopper).toHaveURL(/\/login$/);
    expect((await shopper.request.get("/api/orders")).status()).toBe(401);
  },
);
