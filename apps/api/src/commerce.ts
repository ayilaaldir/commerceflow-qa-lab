import { createHash, randomUUID } from "node:crypto";
import type { Database } from "./db.ts";
import { transaction } from "./db.ts";
import type { CartLine, Cart, Checkout, Order } from "./contracts.ts";

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message);
}
export type Coupon = {
  code: string;
  kind: "fixed" | "percent";
  value: number;
  minimum: number;
  cap: number | null;
  category_id: number | null;
  expires_on: string;
};
export function priceCart(
  lines: Pick<CartLine, "quantity" | "price" | "categoryId">[],
  coupon: Coupon | null,
  day: string,
) {
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  let discount = 0;
  if (coupon) {
    if (coupon.expires_on < day)
      fail(422, "COUPON_EXPIRED", "This discount code has expired.");
    const eligible = lines
      .filter(
        (l) =>
          coupon.category_id === null || coupon.category_id === l.categoryId,
      )
      .reduce((sum, l) => sum + l.quantity * l.price, 0);
    if (!eligible || eligible < coupon.minimum)
      fail(
        422,
        "COUPON_MINIMUM",
        "The eligible items do not meet the coupon minimum.",
      );
    const raw =
      coupon.kind === "fixed"
        ? coupon.value
        : Math.floor((eligible * coupon.value) / 100);
    discount = Math.min(eligible, raw, coupon.cap ?? raw);
  }
  const shipping = subtotal === 0 || subtotal - discount >= 500000 ? 0 : 20000;
  return {
    subtotal,
    discount,
    shipping,
    total: subtotal - discount + shipping,
  };
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function readCart(db: Database, userId: number, day: string): Cart {
  const items = db
    .prepare(
      `SELECT p.id productId,p.name,p.art,p.category_id categoryId,p.price,p.stock,i.quantity
    FROM cart_items i JOIN products p ON p.id=i.product_id WHERE i.user_id=? ORDER BY p.id`,
    )
    .all(userId) as CartLine[];
  const coupon = db
    .prepare(
      "SELECT c.* FROM carts b JOIN coupons c ON c.code=b.coupon WHERE b.user_id=?",
    )
    .get(userId) as Coupon | undefined;
  let couponIssue: string | null = null;
  let totals = priceCart(items, null, day);
  if (coupon) {
    try {
      totals = priceCart(items, coupon, day);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      couponIssue = e.message;
    }
  }
  const quote = hash(
    JSON.stringify([
      items.map((i) => [i.productId, i.quantity, i.price]),
      coupon?.code,
      totals,
    ]),
  );
  return { ...totals, items, coupon: coupon?.code ?? null, couponIssue, quote };
}
export function setQuantity(
  db: Database,
  userId: number,
  productId: number,
  input: number,
  add: boolean,
) {
  const product = db
    .prepare("SELECT stock FROM products WHERE id=?")
    .get(productId);
  if (!product) fail(404, "PRODUCT_UNKNOWN", "Product not found.");
  const existing = db
    .prepare("SELECT quantity FROM cart_items WHERE user_id=? AND product_id=?")
    .get(userId, productId);
  const quantity = input + (add ? Number(existing?.quantity ?? 0) : 0);
  if (!add && !existing)
    fail(404, "ITEM_UNKNOWN", "This product is not in your cart.");
  if (quantity > 10) fail(422, "QUANTITY_LIMIT", "Limit 10 per product.");
  if (quantity > Number(product.stock))
    fail(409, "STOCK_LOW", "There is insufficient stock for this quantity.");
  db.prepare(
    `INSERT INTO cart_items VALUES (?,?,?) ON CONFLICT(user_id,product_id)
    DO UPDATE SET quantity=excluded.quantity`,
  ).run(userId, productId, quantity);
}
export function applyCoupon(
  db: Database,
  userId: number,
  code: string,
  day: string,
) {
  const coupon = db.prepare("SELECT * FROM coupons WHERE code=?").get(code) as
    Coupon | undefined;
  if (!coupon) fail(422, "COUPON_UNKNOWN", "Discount code not found.");
  priceCart(readCart(db, userId, day).items, coupon, day);
  db.prepare("UPDATE carts SET coupon=? WHERE user_id=?").run(code, userId);
}
export function readOrder(db: Database, id: string, owner?: number): Order {
  const row = db
    .prepare(
      `SELECT id,created_at createdAt,recipient,address,city,coupon,subtotal,discount,shipping,total
    FROM orders WHERE id=? AND (? IS NULL OR user_id=?)`,
    )
    .get(id, owner ?? null, owner ?? null);
  if (!row) fail(404, "ORDER_UNKNOWN", "Order not found.");
  const { recipient, address, city, ...summary } = row;
  const items = db
    .prepare(
      "SELECT product_id productId,name,price,quantity FROM order_items WHERE order_id=? ORDER BY product_id",
    )
    .all(id);
  return { ...summary, delivery: { recipient, address, city }, items } as Order;
}
export function checkout(
  db: Database,
  userId: number,
  key: string,
  input: Checkout,
  day: string,
) {
  const fingerprint = hash(
    JSON.stringify([
      input.quote,
      input.payment,
      input.delivery.recipient,
      input.delivery.address,
      input.delivery.city,
    ]),
  );
  const result = transaction(db, () => {
    const previous = db
      .prepare(
        `SELECT i.fingerprint,p.order_id orderId FROM idempotency_records i
      JOIN payment_simulations p ON p.id=i.payment_id WHERE i.user_id=? AND i.key=?`,
      )
      .get(userId, key);
    if (previous) {
      if (previous.fingerprint !== fingerprint)
        fail(
          409,
          "KEY_REUSED",
          "The checkout key belongs to a different request.",
        );
      return { id: previous.orderId as string | null, replay: true };
    }
    const cart = readCart(db, userId, day);
    if (!cart.items.length)
      fail(422, "EMPTY_CART", "Add a product before checkout.");
    if (cart.couponIssue) fail(422, "COUPON_INELIGIBLE", cart.couponIssue);
    if (input.quote !== cart.quote)
      fail(
        409,
        "QUOTE_CHANGED",
        "Your cart changed. Review the current totals.",
      );
    if (cart.items.some((i) => i.quantity > i.stock))
      fail(409, "STOCK_LOW", "Stock changed. Update your cart.");
    const id = input.payment === "success" ? randomUUID() : null;
    if (id) {
      const { recipient, address, city } = input.delivery;
      db.prepare("INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(
        id,
        userId,
        new Date().toISOString(),
        recipient,
        address,
        city,
        cart.coupon,
        cart.subtotal,
        cart.discount,
        cart.shipping,
        cart.total,
      );
      const deduct = db.prepare(
        "UPDATE products SET stock=stock-? WHERE id=? AND stock>=?",
      );
      const item = db.prepare("INSERT INTO order_items VALUES (?,?,?,?,?)");
      for (const line of cart.items) {
        if (
          deduct.run(line.quantity, line.productId, line.quantity).changes !== 1
        )
          fail(409, "STOCK_LOW", "Insufficient stock.");
        item.run(id, line.productId, line.name, line.price, line.quantity);
      }
      db.prepare("DELETE FROM cart_items WHERE user_id=?").run(userId);
      db.prepare("UPDATE carts SET coupon=NULL WHERE user_id=?").run(userId);
    }
    const payment = db
      .prepare(
        "INSERT INTO payment_simulations(user_id,order_id,outcome,amount) VALUES (?,?,?,?)",
      )
      .run(userId, id, input.payment, cart.total);
    db.prepare("INSERT INTO idempotency_records VALUES (?,?,?,?)").run(
      userId,
      key,
      fingerprint,
      payment.lastInsertRowid,
    );
    return { id, replay: false };
  });
  if (result.id === null)
    fail(
      402,
      "PAYMENT_DECLINED",
      "Simulated payment declined. Your cart has been saved.",
    );
  return { order: readOrder(db, result.id, userId), replay: result.replay };
}
