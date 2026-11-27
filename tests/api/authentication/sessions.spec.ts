import { test, expect } from "../../fixtures/store.ts";
import { scenario } from "../../metadata/case.ts";
import { account } from "../../schemas/responses.ts";
import { checkError } from "../../helpers/api.ts";
import { newCustomer } from "../../data/shop.ts";
import { customerEmail } from "../../../apps/api/src/seed.ts";

test(
  ...scenario(
    "API-AUTH-001",
    "Login issues a scoped session for the correct account",
    "AUTH-001",
    "The customer identity and session cookie attributes are correct.",
    "@smoke",
  ),
  async ({ request, lab }) => {
    const r = await request.post("/api/auth/login", {
      data: { email: customerEmail, password: lab.passwords.customer },
    });
    expect(r.status()).toBe(200);
    const cookie = r.headers()["set-cookie"] ?? "";
    expect(
      ["httponly", "samesite=strict", "path=/api"].every((s) =>
        cookie.toLowerCase().includes(s),
      ),
    ).toBe(true);
    const identity = account.parse(await r.json());
    expect(identity).toMatchObject({ email: customerEmail, role: "customer" });
    expect(await (await request.get("/api/auth/me")).json()).toEqual(identity);
  },
);

test(
  ...scenario(
    "API-AUTH-002",
    "Wrong credentials leave the session anonymous",
    "AUTH-001",
    "Login returns INVALID_CREDENTIALS and /me still requires authentication.",
  ),
  async ({ request }) => {
    await checkError(
      await request.post("/api/auth/login", {
        data: { email: customerEmail, password: newCustomer().password },
      }),
      401,
      "INVALID_CREDENTIALS",
    );
    await checkError(await request.get("/api/auth/me"), 401, "AUTH_REQUIRED");
  },
);

test(
  ...scenario(
    "API-AUTH-003",
    "Registration requires complete synthetic credentials",
    "AUTH-002",
    "Missing fields, malformed email and a non-test domain cannot create accounts.",
  ),
  async ({ request, lab }) => {
    const b = newCustomer();
    for (const data of [
      { email: b.email },
      { ...b, email: "bad" },
      { ...b, email: "person@example.org" },
    ])
      await checkError(
        await request.post("/api/auth/register", { data }),
        400,
        "VALIDATION",
      );
    expect(lab.db.prepare("SELECT COUNT(*) n FROM users").get()?.n).toBe(2);
  },
);

test(
  ...scenario(
    "API-AUTH-004",
    "Registration normalizes email and rejects a duplicate",
    "AUTH-001 AUTH-002",
    "The first call creates a customer and case-insensitive repetition returns conflict.",
  ),
  async ({ request }) => {
    const b = newCustomer();
    const r = await request.post("/api/auth/register", { data: b });
    expect(r.status()).toBe(201);
    expect(account.parse(await r.json())).toMatchObject({
      email: b.email,
      role: "customer",
    });
    await checkError(
      await request.post("/api/auth/register", {
        data: { ...b, email: b.email.toUpperCase() },
      }),
      409,
      "EMAIL_EXISTS",
    );
  },
);

test(
  ...scenario(
    "API-AUTH-005",
    "Logout revokes the saved session",
    "AUTH-001 ORD-001",
    "A previously valid local session loses access after logout.",
  ),
  async ({ customer, playwright, lab }) => {
    const previous = await customer.storageState();
    expect((await customer.post("/api/auth/logout")).status()).toBe(200);
    const old = await playwright.request.newContext({
      baseURL: lab.apiURL,
      storageState: previous,
    });
    try {
      await checkError(await old.get("/api/cart"), 401, "AUTH_REQUIRED");
    } finally {
      await old.dispose();
    }
  },
);
