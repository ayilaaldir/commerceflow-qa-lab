import { z } from "zod";
export const integer = z.int().nonnegative();
export const money = integer;
export const id = z.int().positive();
export const userSchema = z.object({
  id,
  email: z.email(),
  role: z.enum(["customer", "admin"]),
});
export const categorySchema = z.object({ id, name: z.string() });
export const productSchema = z.object({
  id,
  name: z.string(),
  categoryId: id,
  category: z.string(),
  description: z.string(),
  art: z.string(),
  price: money,
  stock: integer,
});
export const totalsSchema = z.object({
  subtotal: money,
  discount: money,
  shipping: money,
  total: money,
});
export const lineSchema = z.object({
  productId: id,
  name: z.string(),
  art: z.string(),
  categoryId: id,
  price: money,
  stock: integer,
  quantity: id,
});
export const cartSchema = totalsSchema.extend({
  items: z.array(lineSchema),
  coupon: z.string().nullable(),
  couponIssue: z.string().nullable(),
  quote: z.string(),
});
export const orderSchema = totalsSchema.extend({
  id: z.string(),
  createdAt: z.string(),
  coupon: z.string().nullable(),
  delivery: z.object({
    recipient: z.string(),
    address: z.string(),
    city: z.string(),
  }),
  items: z.array(
    z.object({ productId: id, name: z.string(), price: money, quantity: id }),
  ),
});
export const pageSchema = z.object({
  page: id,
  pageSize: id,
  total: integer,
  pages: integer,
});
export const catalogSchema = z.object({
  items: z.array(productSchema),
  pagination: pageSchema,
});
export const ordersSchema = z.object({
  items: z.array(orderSchema),
  pagination: pageSchema,
});
export const errorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export const credentials = z.strictObject({
  email: z
    .email()
    .max(160)
    .toLowerCase()
    .endsWith(".test", "Use a fictional email ending in .test."),
  password: z.string().min(8).max(128),
});
export const listQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
});
export const catalogQuery = listQuery.extend({
  q: z.string().trim().max(100).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().nonnegative().optional(),
  sort: z.enum(["featured", "price-asc", "price-desc"]).default("featured"),
});
export const quantity = z
  .int()
  .min(1, "Quantity must be at least 1.")
  .max(10, "Limit 10 per product.");
export const deliverySchema = z.strictObject({
  recipient: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(180),
  city: z.string().trim().min(2).max(80),
});
export const checkoutSchema = z.strictObject({
  delivery: deliverySchema,
  payment: z.enum(["success", "decline"]),
  quote: z.string().regex(/^[a-f0-9]{64}$/),
});
export const keySchema = z.uuid();
export type Cart = z.infer<typeof cartSchema>;
export type Order = z.infer<typeof orderSchema>;
export type Product = z.infer<typeof productSchema>;
export type CartLine = z.infer<typeof lineSchema>;
export type Checkout = z.infer<typeof checkoutSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type Orders = z.infer<typeof ordersSchema>;
export type Account = z.infer<typeof userSchema>;
