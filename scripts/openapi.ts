import { z } from "zod";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "../apps/api/src/app.ts";
import { openDatabase, root } from "../apps/api/src/db.ts";
import * as contract from "../apps/api/src/contracts.ts";
const db = openDatabase("memory");
const { endpoints } = createApp(db, () => "2026-01-15");
db.close();
function schema(s: z.ZodType, io: "input" | "output" = "output") {
  const value = z.toJSONSchema(s, { target: "draft-2020-12", io });
  delete value.$schema;
  return value;
}
const reusable: Record<string, z.ZodType> = {
  User: contract.userSchema,
  Product: contract.productSchema,
  Cart: contract.cartSchema,
  Catalog: contract.catalogSchema,
  Order: contract.orderSchema,
  OrderPage: contract.ordersSchema,
  Error: contract.errorSchema,
  Credentials: contract.credentials,
  Checkout: contract.checkoutSchema,
};
const schemas = Object.fromEntries(
  Object.entries(reusable).map(([name, s]) => [
    name,
    schema(s, ["Credentials", "Checkout"].includes(name) ? "input" : "output"),
  ]),
);
const json = (s: z.ZodType, io: "input" | "output" = "output") => {
  const name = Object.keys(reusable).find((key) => reusable[key] === s);
  return {
    "application/json": {
      schema: name ? { $ref: "#/components/schemas/" + name } : schema(s, io),
    },
  };
};
const paths: Record<string, Record<string, unknown>> = {};
for (const e of endpoints) {
  const path = e.path.replace(/:(\w+)/g, "{$1}");
  const parameters: unknown[] = [];
  for (const [, name] of e.path.matchAll(/:(\w+)/g))
    parameters.push({
      in: "path",
      name,
      required: true,
      schema:
        name === "id"
          ? { type: "integer", minimum: 1 }
          : { type: "string", format: "uuid" },
    });
  if (e.key)
    parameters.push({
      in: "header",
      name: "Idempotency-Key",
      required: true,
      schema: { type: "string", format: "uuid" },
    });
  if (e.query)
    for (const [name, field] of Object.entries(e.query.shape))
      parameters.push({
        in: "query",
        name,
        required: false,
        schema: schema(field as z.ZodType, "input"),
      });
  const responses: Record<string, unknown> = {
    [String(e.status ?? 200)]: {
      description: "Success",
      content: json(e.output),
    },
  };
  if (e.key)
    responses["200"] = {
      description: "Previously committed order replayed",
      content: json(e.output),
    };
  const meanings: Record<number, string> = {
    400: "Invalid request",
    401: "Missing or invalid credentials",
    402: "Simulated decline",
    403: "Insufficient role or invalid browser origin",
    404: "Unknown or inaccessible resource",
    409: "Conflict with current state",
    413: "Request too large",
    422: "Business rule violation",
    500: "Internal error",
  };
  for (const status of new Set([
    400,
    500,
    ...(e.method !== "get" ? [403, 413] : []),
    ...(e.access ? [401] : []),
    ...(e.access === "admin" ? [403] : []),
    ...(e.errors ?? []),
  ]))
    responses[status] = {
      description: meanings[status],
      content: json(contract.errorSchema),
    };
  (paths[path] ??= {})[e.method] = {
    summary: e.summary,
    description:
      e.access && e.access !== "user"
        ? "Required role: " + e.access
        : undefined,
    security: e.access ? [{ cookieSession: [] }] : [],
    parameters,
    requestBody: e.body
      ? { required: true, content: json(e.body, "input") }
      : undefined,
    responses,
  };
}
const document = {
  openapi: "3.1.0",
  info: { title: "CommerceFlow Store API", version: "0.1.0" },
  servers: [{ url: "/api" }],
  components: {
    schemas,
    securitySchemes: {
      cookieSession: { type: "apiKey", in: "cookie", name: "cf_session" },
    },
  },
  paths,
};
writeFileSync(
  join(root, "docs", "openapi.json"),
  JSON.stringify(document, null, 2) + "\n",
);
console.log(endpoints.length + " operations documented.");
