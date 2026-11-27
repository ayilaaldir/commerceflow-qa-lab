import { test, expect } from "../fixtures/store.ts";
import { scenario } from "../metadata/case.ts";
import { addItem, getCart } from "../helpers/api.ts";
import { CheckoutPage } from "../pages/store.ts";
import { available, orderCount, verifyIntegrity } from "../database/verify.ts";

for (const [id, committed] of [
  ["E2E-RECOVERY-001", true],
  ["E2E-RECOVERY-002", false],
] as const) {
  test(
    ...scenario(
      id,
      committed
        ? "Recover a committed purchase after its response is lost"
        : "Recover an interrupted checkout that never reached the API",
      "ORD-004 ORD-002 DATA-002 DATA-003",
      "After same-tab reload the exact original intent yields one receipt, one settlement and one deduction.",
    ),
    async ({ shopper, lab }, info) => {
      const stock = available(lab.db, 8);
      await addItem(shopper.request, 8, 2);
      await shopper.goto("/checkout");
      const form = new CheckoutPage(shopper);
      await form.fill();
      let identity: string | undefined,
        body: string | null,
        committedId: string | undefined,
        serverStatus: number | undefined;
      await shopper.route(
        "**/api/checkout",
        async (route) => {
          identity =
            (await route.request().headerValue("idempotency-key")) ?? undefined;
          body = route.request().postData();
          if (committed) {
            const upstream = await route.fetch({ maxRetries: 0 });
            serverStatus = upstream.status();
            committedId = (await upstream.json()).id;
          }
          await route.abort("failed");
        },
        { times: 1 },
      );
      await form.place("success");
      await expect(shopper.getByRole("alert")).toBeVisible();
      const atLoss = orderCount(lab.db);
      expect(identity).toBeTruthy();
      expect(atLoss).toBe(Number(committed));
      expect(available(lab.db, 8)).toBe(stock - 2 * Number(committed));
      if (committed) {
        expect(serverStatus).toBe(201);
        expect(lab.db.prepare("SELECT id FROM orders").get()?.id).toBe(
          committedId,
        );
      }
      await shopper.reload();
      const response = shopper.waitForResponse(
        (r) =>
          r.url().endsWith("/api/checkout") && r.request().method() === "POST",
      );
      await shopper
        .getByRole("button", { name: "Retry submitted checkout" })
        .click();
      const replay = await response;
      expect(
        (await replay.request().headerValue("idempotency-key")) === identity,
      ).toBe(true);
      expect(replay.request().postData() === body!).toBe(true);
      expect(replay.status()).toBe(committed ? 200 : 201);
      const receipt = (await replay.json()).id;
      if (committed) expect(receipt).toBe(committedId);
      await expect(
        shopper.getByRole("heading", { name: "Order confirmed" }),
      ).toBeVisible();
      await shopper.getByRole("link", { name: "View order history" }).click();
      await expect(
        shopper.getByRole("link", { name: "Order " + receipt.slice(0, 8) }),
      ).toBeVisible();
      expect((await getCart(shopper.request)).items).toEqual([]);
      expect(orderCount(lab.db)).toBe(1);
      expect(
        lab.db.prepare("SELECT COUNT(*) n FROM payment_simulations").get()?.n,
      ).toBe(1);
      expect(available(lab.db, 8)).toBe(stock - 2);
      verifyIntegrity(lab.db);
      info.annotations.push({
        type: "observation",
        description: JSON.stringify({
          forwarded: committed,
          firstServerStatus: serverStatus ?? null,
          ordersAtLoss: atLoss,
          retryStatus: replay.status(),
          sameIdentityAndBody: true,
          initial: stock,
          remaining: available(lab.db, 8),
          orders: orderCount(lab.db),
          cartLines: 0,
        }),
      });
    },
  );
}
