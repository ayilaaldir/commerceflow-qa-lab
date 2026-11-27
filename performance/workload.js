/* global __ENV */
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";
import { transact } from "./transactions.js";

const config = JSON.parse(__ENV.CF_PERFORMANCE_CONFIG || "{}");
const origin = config.origin;
if (
  !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) ||
  !/^[a-f0-9]{48}$/.test(config.identity)
)
  throw Error("Expected a fixture-owned loopback origin and identifier.");

const transactional = config.name === "transactions";
const requests = new Counter("commerce_requests");
const errors = new Rate("commerce_unexpected_errors");
const business = new Rate("commerce_business_checks");
const latency = new Trend("commerce_latency", true);
const product = new Trend("commerce_product_latency", true);
const checkout = new Trend("commerce_checkout_latency", true);
const thresholds = {
  commerce_unexpected_errors: ["rate<0.01"],
  commerce_business_checks: ["rate>0.99"],
  ...(transactional
    ? { commerce_checkout_latency: ["p(95)<1000"] }
    : { commerce_product_latency: ["p(95)<500"] }),
};
if (config.name === "threshold-probe")
  thresholds.commerce_product_latency.push("p(95)<0");
export const options = {
  scenarios: { workload: config.schedule },
  thresholds,
  maxRedirects: 0,
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)"],
  summaryTimeUnit: "ms",
};
const headers = { "x-cf-performance-case": config.identity };
export function setup() {
  const response = http.get(origin + "/api/health", {
    headers,
    redirects: 0,
    timeout: "2s",
  });
  if (
    response.status !== 200 ||
    response.headers["X-Cf-Performance-Case"] !== config.identity
  )
    throw Error(
      "The listener did not prove ownership of the isolated fixture.",
    );
}
function send(method, path, name, status, validate, extra = {}, data = null) {
  const isCheckout = name.startsWith("checkout.");
  const tags = { name, workload: transactional ? "transactions" : "catalog" };
  const response = http.request(
    method,
    origin + path,
    data === null ? null : JSON.stringify(data),
    {
      headers: { ...headers, ...extra },
      tags,
      timeout: "3s",
      responseCallback: http.expectedStatuses(status),
    },
  );
  requests.add(1);
  errors.add(response.status !== status);
  latency.add(response.timings.duration);
  if (!transactional) product.add(response.timings.duration);
  if (isCheckout) checkout.add(response.timings.duration);
  let body;
  try {
    body = response.json();
  } catch {
    body = null;
  }
  const ok = check(
    response,
    {
      [name + " business response"]: (r) =>
        r.status === status && !!body && validate(body),
    },
    tags,
  );
  business.add(ok);
  return { ok, body };
}
function page(body, total) {
  return (
    body.pagination?.total === total &&
    body.pagination?.page === 1 &&
    Array.isArray(body.items) &&
    body.items.length === 12
  );
}
function headphones(item) {
  return (
    item.id === 1 &&
    item.name === "Arc Wireless Headphones" &&
    item.price === 425000
  );
}
export default function () {
  if (transactional) {
    transact(config, send);
    return;
  }
  send(
    "GET",
    "/api/products?pageSize=12",
    "products.list",
    200,
    (body) => page(body, 96) && headphones(body.items[0]),
  );
  if (config.name !== "smoke" && config.name !== "threshold-probe") {
    send("GET", "/api/products/1", "products.detail", 200, headphones);
    send(
      "GET",
      "/api/products?q=arc%20wireless%20headphones",
      "products.search",
      200,
      (body) =>
        body.pagination?.total === 8 &&
        Array.isArray(body.items) &&
        body.items.length === 8 &&
        body.items.every((item) =>
          item.name.startsWith("Arc Wireless Headphones"),
        ),
    );
    send(
      "GET",
      "/api/products?categoryId=1",
      "products.category",
      200,
      (body) =>
        Array.isArray(body.items) &&
        body.items.length === 12 &&
        body.items.every((item) => item.categoryId === 1),
    );
  }
  sleep(config.pauseMs / 1000);
}
export function handleSummary(data) {
  return { [config.summary]: JSON.stringify(data, null, 2) + "\n" };
}
