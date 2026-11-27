import { describe, expect, it } from "vitest";
import { priceCart, type Coupon } from "../src/commerce.ts";
const day = "2026-01-15";
const line = (price: number, quantity = 1, categoryId = 1) => ({
  price,
  quantity,
  categoryId,
});
const base: Coupon = {
  code: "TEST",
  kind: "percent",
  value: 10,
  minimum: 0,
  cap: 50000,
  category_id: null,
  expires_on: day,
};
describe("Integer IDR pricing", () => {
  it("UNIT-PRICE-001 has zero balances for an empty cart", () => {
    expect(priceCart([], null, day)).toEqual({
      subtotal: 0,
      discount: 0,
      shipping: 0,
      total: 0,
    });
  });
  it("UNIT-PRICE-002 applies the shipping threshold after discount including its exact boundary", () => {
    expect(priceCart([line(500000)], null, day).shipping).toBe(0);
    expect(priceCart([line(499999)], null, day).shipping).toBe(20000);
    expect(priceCart([line(500000)], base, day)).toEqual({
      subtotal: 500000,
      discount: 50000,
      shipping: 20000,
      total: 470000,
    });
  });
  it("UNIT-PRICE-003 caps percentage discounts and keeps the unit snapshots in whole IDR", () => {
    expect(priceCart([line(425000, 2)], base, day)).toEqual({
      subtotal: 850000,
      discount: 50000,
      shipping: 0,
      total: 800000,
    });
  });
  it("UNIT-PRICE-004 floors fractional rupiah on the eligible category subtotal only", () => {
    expect(
      priceCart(
        [line(100009, 1, 2), line(600000)],
        { ...base, category_id: 2 },
        day,
      ).discount,
    ).toBe(10000);
  });
  it("UNIT-PRICE-005 requires the minimum spend in the eligible category", () => {
    expect(() =>
      priceCart(
        [line(99999, 1, 2), line(600000)],
        { ...base, minimum: 100000, category_id: 2 },
        day,
      ),
    ).toThrow(/minimum/);
  });
  it("UNIT-PRICE-006 clamps oversized fixed discounts to eligible merchandise", () => {
    expect(
      priceCart([line(100)], { ...base, kind: "fixed", value: 900 }, day),
    ).toEqual({ subtotal: 100, discount: 100, shipping: 20000, total: 20000 });
  });
  it("UNIT-PRICE-007 accepts the expiration day and rejects the next day", () => {
    expect(priceCart([line(100)], base, day).discount).toBe(10);
    expect(() => priceCart([line(100)], base, "2026-01-16")).toThrow(/expired/);
  });

  it("UNIT-PRICE-008 aggregates eligible lines before rounding", () => {
    const lines = [line(19), line(19)];
    expect(priceCart(lines, base, day).discount).toBe(3);
  });
  it("UNIT-PRICE-009 accepts the exact minimum while excluding other categories from the discount", () => {
    expect(
      priceCart(
        [line(50000, 2, 2), line(250000)],
        { ...base, category_id: 2, minimum: 100000 },
        day,
      ),
    ).toEqual({
      subtotal: 350000,
      discount: 10000,
      shipping: 20000,
      total: 360000,
    });
  });
});
