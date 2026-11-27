import exec from "k6/execution";
import { Counter } from "k6/metrics";

const declines = new Counter("commerce_expected_declines");
export function transact(config, send) {
  const user = exec.vu.idInTest;
  const headers = {
    Cookie: "cf_session=" + config.sessions[user - 1],
    "Content-Type": "application/json",
  };
  const validCart = (data) =>
    data.items?.length === 1 &&
    data.items[0].productId === 8 &&
    data.items[0].quantity === 1 &&
    data.subtotal === 75000 &&
    data.shipping === 20000 &&
    data.total === 95000 &&
    /^[a-f0-9]{64}$/.test(data.quote);
  const cart = send(
    "POST",
    "/api/cart/items",
    "cart.add",
    200,
    validCart,
    headers,
    { productId: 8, quantity: 1 },
  );
  if (!cart.ok) return;
  const read = send(
    "GET",
    "/api/cart",
    "cart.read",
    200,
    (data) => validCart(data) && data.quote === cart.body.quote,
    headers,
  );
  if (!read.ok) return;
  const declined = user % 4 === 0;
  const body = {
    quote: read.body.quote,
    payment: declined ? "decline" : "success",
    delivery: {
      recipient: "Performance Shopper",
      address: "10 Example Lane",
      city: "Demo City",
    },
  };
  const checkoutHeaders = {
    ...headers,
    "Idempotency-Key": crypto.randomUUID(),
  };
  const validOrder = (data) =>
    typeof data.id === "string" &&
    data.total === 95000 &&
    data.items?.length === 1 &&
    data.items[0].productId === 8 &&
    data.items[0].price === 75000 &&
    data.items[0].quantity === 1;
  const validDecline = (data) => data.error?.code === "PAYMENT_DECLINED";
  const first = send(
    "POST",
    "/api/checkout",
    "checkout.create",
    declined ? 402 : 201,
    declined ? validDecline : validOrder,
    checkoutHeaders,
    body,
  );
  if (!first.ok) return;
  const replay = send(
    "POST",
    "/api/checkout",
    "checkout.replay",
    declined ? 402 : 200,
    declined
      ? validDecline
      : (data) => validOrder(data) && data.id === first.body.id,
    checkoutHeaders,
    body,
  );
  // One expected rejection metric per observed request, distinct from rejected orders.
  declines.add(declined ? 1 + Number(replay.ok) : 0);
}
