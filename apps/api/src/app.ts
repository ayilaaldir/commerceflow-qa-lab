import express, {
  type Request,
  type Response,
  type ErrorRequestHandler,
} from "express";
import { z } from "zod";
import type { SQLInputValue } from "node:sqlite";
import { transaction, type Database } from "./db.ts";
import {
  currentUser,
  issueSession,
  passwordHash,
  passwordMatches,
  sessionDigest,
  ttl,
  type User,
} from "./auth.ts";
import {
  applyCoupon,
  checkout,
  fail,
  HttpError,
  readCart,
  readOrder,
  setQuantity,
} from "./commerce.ts";
import * as s from "./contracts.ts";

const authOptions = {
  httpOnly: true,
  sameSite: "strict" as const,
  path: "/api",
};
const productSelect =
  "SELECT p.id,p.name,p.category_id categoryId,c.name category,p.description,p.art,p.price,p.stock FROM products p JOIN categories c ON c.id=p.category_id";
const noBody = z.undefined();
type Route = {
  method: "get" | "post" | "patch" | "put" | "delete";
  path: string;
  summary: string;
  access?: "user" | User["role"];
  output: z.ZodType;
  status?: number;
  errors?: number[];
  key?: boolean;
};
export type Endpoint = Route & { body?: z.ZodType; query?: z.ZodObject };
type Context = {
  req: Request;
  res: Response;
  userId: number;
  id: number;
  orderId: string;
};
export function createApp(db: Database, day: () => string) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (
        !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host
      )
        return next(
          new HttpError(
            403,
            "ORIGIN_DENIED",
            "This request must come from the local store.",
          ),
        );
      next();
    },
    express.json({ limit: "16kb" }),
  );
  const endpoints: Endpoint[] = [];
  function add<
    B extends z.ZodType = typeof noBody,
    Q extends z.ZodObject = z.ZodObject,
  >(
    spec: Route & { body?: B; query?: Q },
    action: (ctx: Context, body: z.output<B>, query: z.output<Q>) => unknown,
  ) {
    endpoints.push(spec);
    app[spec.method]("/api" + spec.path, (req, res) => {
      let user: User | undefined;
      if (spec.access) {
        user = currentUser(db, req);
        if (!user) fail(401, "AUTH_REQUIRED", "Sign in to continue.");
        if (spec.access === "admin" && user.role !== "admin")
          fail(403, "ADMIN_REQUIRED", "Administrator access is required.");
        if (spec.access === "customer" && user.role !== "customer")
          fail(
            403,
            "CUSTOMER_REQUIRED",
            "Checkout requires a customer account.",
          );
      }
      const body = (spec.body ?? noBody).parse(req.body) as z.output<B>;
      const query = (spec.query ?? z.strictObject({})).parse(
        req.query,
      ) as z.output<Q>;
      const id = req.params.id
        ? z.coerce.number().int().positive().parse(req.params.id)
        : 0;
      const orderId = req.params.orderId
        ? z.uuid().parse(req.params.orderId)
        : "";
      res.status(spec.status ?? 200);
      res.json(
        action({ req, res, userId: user?.id ?? 0, id, orderId }, body, query),
      );
    });
  }
  add(
    {
      method: "get",
      path: "/health",
      summary: "Read database health",
      output: z.object({ status: z.literal("ok") }),
    },
    () => {
      db.prepare("SELECT COUNT(*) FROM products").get();
      return { status: "ok" };
    },
  );
  function signIn(user: User, res: Response, req: Request) {
    db.prepare("DELETE FROM sessions WHERE digest=?").run(sessionDigest(req));
    res.cookie("cf_session", issueSession(db, user.id), {
      ...authOptions,
      maxAge: ttl,
    });
    return { id: user.id, email: user.email, role: user.role };
  }
  add(
    {
      method: "post",
      path: "/auth/register",
      summary: "Create a synthetic customer and start a session",
      body: s.credentials,
      output: s.userSchema,
      status: 201,
      errors: [409],
    },
    ({ req, res }, body) =>
      transaction(db, () => {
        if (db.prepare("SELECT id FROM users WHERE email=?").get(body.email))
          fail(409, "EMAIL_EXISTS", "This email is already registered.");
        const row = db
          .prepare(
            "INSERT INTO users(email,password_hash,role) VALUES (?,?,'customer')",
          )
          .run(body.email, passwordHash(body.password));
        const id = Number(row.lastInsertRowid);
        db.prepare("INSERT INTO carts(user_id) VALUES (?)").run(id);
        return signIn({ id, email: body.email, role: "customer" }, res, req);
      }),
  );
  add(
    {
      method: "post",
      path: "/auth/login",
      summary: "Start a local session",
      body: s.credentials,
      output: s.userSchema,
      errors: [401],
    },
    ({ req, res }, body) => {
      const row = db
        .prepare("SELECT id,email,role,password_hash FROM users WHERE email=?")
        .get(body.email) as (User & { password_hash: string }) | undefined;
      if (!row || !passwordMatches(body.password, row.password_hash))
        fail(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      return transaction(db, () => signIn(row, res, req));
    },
  );
  add(
    {
      method: "get",
      path: "/auth/me",
      summary: "Read the signed-in account",
      access: "user",
      output: s.userSchema,
    },
    ({ req }) => currentUser(db, req),
  );
  add(
    {
      method: "post",
      path: "/auth/logout",
      summary: "Invalidate the current session",
      output: z.object({ signedOut: z.literal(true) }),
    },
    ({ req, res }) => {
      db.prepare("DELETE FROM sessions WHERE digest=?").run(sessionDigest(req));
      res.clearCookie("cf_session", authOptions);
      return { signedOut: true };
    },
  );
  add(
    {
      method: "get",
      path: "/categories",
      summary: "List product categories",
      output: z.array(s.categorySchema),
    },
    () => db.prepare("SELECT id,name FROM categories ORDER BY id").all(),
  );
  add(
    {
      method: "get",
      path: "/products",
      summary: "Browse and filter products with stable pagination",
      query: s.catalogQuery,
      output: s.catalogSchema,
    },
    (_ctx, _body, q) => {
      const conditions: string[] = [],
        args: SQLInputValue[] = [];
      function filter(sql: string, value: SQLInputValue) {
        conditions.push(sql);
        args.push(value);
      }
      if (q.q)
        filter("instr(lower(p.name || ' ' || p.description),lower(?))>0", q.q);
      if (q.categoryId) filter("p.category_id=?", q.categoryId);
      if (q.minPrice !== undefined) filter("p.price>=?", q.minPrice);
      if (q.maxPrice !== undefined) filter("p.price<=?", q.maxPrice);
      if (
        q.minPrice !== undefined &&
        q.maxPrice !== undefined &&
        q.minPrice > q.maxPrice
      )
        fail(400, "PRICE_RANGE", "Minimum price exceeds maximum price.");
      const where = conditions.length
        ? " WHERE " + conditions.join(" AND ")
        : "";
      const order = {
        featured: "p.id",
        "price-asc": "p.price,p.id",
        "price-desc": "p.price DESC,p.id",
      }[q.sort];
      const total = Number(
        db.prepare("SELECT COUNT(*) n FROM products p" + where).get(...args)?.n,
      );
      const items = db
        .prepare(
          productSelect + where + " ORDER BY " + order + " LIMIT ? OFFSET ?",
        )
        .all(...args, q.pageSize, (q.page - 1) * q.pageSize);
      return {
        items,
        pagination: {
          page: q.page,
          pageSize: q.pageSize,
          total,
          pages: Math.ceil(total / q.pageSize),
        },
      };
    },
  );
  const productById = (id: number) =>
    db.prepare(productSelect + " WHERE p.id=?").get(id) ??
    fail(404, "PRODUCT_UNKNOWN", "Product not found.");
  add(
    {
      method: "get",
      path: "/products/:id",
      summary: "Read product details and stock",
      output: s.productSchema,
      errors: [404],
    },
    ({ id }) => productById(id),
  );
  const cart = (userId: number) => readCart(db, userId, day());
  function edit(userId: number, change: () => void) {
    return transaction(db, () => {
      change();
      db.prepare(
        "UPDATE carts SET coupon=NULL WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM cart_items WHERE user_id=?)",
      ).run(userId, userId);
      return cart(userId);
    });
  }
  add(
    {
      method: "get",
      path: "/cart",
      summary: "Read the current cart and checkout quote",
      access: "user",
      output: s.cartSchema,
    },
    ({ userId }) => cart(userId),
  );
  add(
    {
      method: "post",
      path: "/cart/items",
      summary: "Add quantity to a cart line",
      access: "user",
      body: z.strictObject({ productId: s.id, quantity: s.quantity }),
      output: s.cartSchema,
      errors: [404, 409, 422],
    },
    ({ userId }, b) =>
      edit(userId, () =>
        setQuantity(db, userId, b.productId, b.quantity, true),
      ),
  );
  add(
    {
      method: "patch",
      path: "/cart/items/:id",
      summary: "Replace a cart line quantity",
      access: "user",
      body: z.strictObject({ quantity: s.quantity }),
      output: s.cartSchema,
      errors: [404, 409, 422],
    },
    ({ id, userId }, b) =>
      edit(userId, () => setQuantity(db, userId, id, b.quantity, false)),
  );
  add(
    {
      method: "delete",
      path: "/cart/items/:id",
      summary: "Remove a cart line",
      access: "user",
      output: s.cartSchema,
    },
    ({ id, userId }) =>
      edit(userId, () => {
        db.prepare(
          "DELETE FROM cart_items WHERE user_id=? AND product_id=?",
        ).run(userId, id);
      }),
  );
  add(
    {
      method: "put",
      path: "/cart/coupon",
      summary: "Apply an eligible discount",
      access: "user",
      body: z.strictObject({
        code: z.string().trim().min(1).max(32).toUpperCase(),
      }),
      output: s.cartSchema,
      errors: [422],
    },
    ({ userId }, b) =>
      edit(userId, () => applyCoupon(db, userId, b.code, day())),
  );
  add(
    {
      method: "delete",
      path: "/cart/coupon",
      summary: "Remove the current discount",
      access: "user",
      output: s.cartSchema,
    },
    ({ userId }) =>
      edit(userId, () => {
        db.prepare("UPDATE carts SET coupon=NULL WHERE user_id=?").run(userId);
      }),
  );
  add(
    {
      method: "post",
      path: "/checkout",
      summary: "Commit or replay a simulated checkout",
      access: "customer",
      key: true,
      body: s.checkoutSchema,
      output: s.orderSchema,
      status: 201,
      errors: [402, 409, 422],
    },
    ({ req, res, userId }, b) => {
      const key = s.keySchema.parse(req.header("Idempotency-Key"));
      const result = checkout(db, userId, key, b, day());
      res.status(result.replay ? 200 : 201);
      return result.order;
    },
  );
  function orderList(owner: number | null, q: z.infer<typeof s.listQuery>) {
    const scope = " WHERE (? IS NULL OR user_id=?)";
    const total = Number(
      db.prepare("SELECT COUNT(*) n FROM orders" + scope).get(owner, owner)?.n,
    );
    const ids = db
      .prepare(
        "SELECT id FROM orders" +
          scope +
          " ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?",
      )
      .all(owner, owner, q.pageSize, (q.page - 1) * q.pageSize);
    return {
      items: ids.map((row) =>
        readOrder(db, String(row.id), owner ?? undefined),
      ),
      pagination: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        pages: Math.ceil(total / q.pageSize),
      },
    };
  }
  add(
    {
      method: "get",
      path: "/orders",
      summary: "List own orders",
      access: "user",
      query: s.listQuery,
      output: s.ordersSchema,
    },
    ({ userId }, _b, q) => orderList(userId, q),
  );
  add(
    {
      method: "get",
      path: "/orders/:orderId",
      summary: "Read an owned order",
      access: "user",
      output: s.orderSchema,
      errors: [404],
    },
    ({ userId, orderId }) => readOrder(db, orderId, userId),
  );
  add(
    {
      method: "get",
      path: "/admin/orders",
      summary: "List all order records",
      access: "admin",
      query: s.listQuery,
      output: s.ordersSchema,
    },
    (_c, _b, q) => orderList(null, q),
  );
  add(
    {
      method: "patch",
      path: "/admin/products/:id/stock",
      summary: "Set available inventory",
      access: "admin",
      body: z.strictObject({ stock: z.int().min(0).max(100000) }),
      output: s.productSchema,
      errors: [404],
    },
    ({ id }, b) =>
      transaction(db, () => {
        db.prepare("UPDATE products SET stock=? WHERE id=?").run(b.stock, id);
        return productById(id);
      }),
  );
  app.use("/api", (_req, res) =>
    res.status(404).json({
      error: { code: "ROUTE_UNKNOWN", message: "API route not found." },
    }),
  );
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      res.status(400).json({
        error: {
          code: "VALIDATION",
          message: [issue.path.join("."), issue.message]
            .filter(Boolean)
            .join(" — "),
        },
      });
      return;
    }
    const status =
      error instanceof HttpError
        ? error.status
        : error.type === "entity.parse.failed"
          ? 400
          : error.type === "entity.too.large"
            ? 413
            : 500;
    const fallback =
      status === 400
        ? "Invalid JSON body."
        : status === 413
          ? "Request body too large."
          : "An internal error occurred.";
    res.status(status).json({
      error: {
        code: error instanceof HttpError ? error.code : "REQUEST_ERROR",
        message: error instanceof HttpError ? error.message : fallback,
      },
    });
  };
  app.use(errors);
  return { app, endpoints };
}
