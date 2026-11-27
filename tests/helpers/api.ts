import {
  expect,
  type APIRequestContext,
  type APIResponse,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
import { cart, catalog, order, problem } from "../schemas/responses.ts";
import { checkoutInput } from "../data/shop.ts";
export async function checkError(r: APIResponse, status: number, code: string) {
  expect(r.status()).toBe(status);
  expect(r.headers()["content-type"]).toContain("application/json");
  expect(problem.parse(await r.json()).error.code).toBe(code);
}
export async function getCart(ctx: APIRequestContext) {
  const r = await ctx.get("/api/cart");
  expect(r.status()).toBe(200);
  return cart.parse(await r.json());
}
export async function addItem(
  ctx: APIRequestContext,
  productId = 1,
  quantity = 1,
) {
  const r = await ctx.post("/api/cart/items", {
    data: { productId, quantity },
  });
  expect(r.status()).toBe(200);
  return cart.parse(await r.json());
}
export async function products(ctx: APIRequestContext, query = "") {
  const r = await ctx.get("/api/products" + query);
  expect(r.status()).toBe(200);
  return catalog.parse(await r.json());
}
export async function checkout(
  ctx: APIRequestContext,
  quote: string,
  payment: "success" | "decline" = "success",
  key: string = randomUUID(),
) {
  return ctx.post("/api/checkout", {
    data: checkoutInput(quote, payment),
    headers: { "Idempotency-Key": key },
  });
}
export async function buy(ctx: APIRequestContext) {
  const c = await addItem(ctx);
  const r = await checkout(ctx, c.quote);
  expect(r.status()).toBe(201);
  return order.parse(await r.json());
}
