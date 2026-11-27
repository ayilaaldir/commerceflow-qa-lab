import { z } from "zod";
const amount = z.int().nonnegative(),
  id = z.int().positive();
export const account = z.strictObject({
  id,
  email: z.email(),
  role: z.enum(["customer", "admin"]),
});
export const problem = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1),
    message: z.string().min(1),
  }),
});
export const product = z.object({
  id,
  name: z.string().min(1),
  description: z.string(),
  categoryId: id,
  category: z.string(),
  art: z.string(),
  price: id,
  stock: amount,
});
export const catalog = z.object({
  items: z.array(product),
  pagination: z.object({
    page: id,
    pageSize: id,
    total: amount,
    pages: amount,
  }),
});
const money = {
  subtotal: amount,
  discount: amount,
  shipping: amount,
  total: amount,
};
export const cart = z.object({
  ...money,
  quote: z.string().regex(/^[a-f0-9]{64}$/),
  coupon: z.string().nullable(),
  couponIssue: z.string().nullable(),
  items: z.array(
    z.object({
      productId: id,
      name: z.string(),
      quantity: id.max(10),
      price: id,
      stock: amount,
    }),
  ),
});
export const order = z.object({
  ...money,
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  coupon: z.string().nullable(),
  delivery: z.object({
    recipient: z.string(),
    address: z.string(),
    city: z.string(),
  }),
  items: z
    .array(
      z.object({ productId: id, name: z.string(), quantity: id, price: id }),
    )
    .min(1),
});
