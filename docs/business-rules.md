# Business rules and fixtures

## Catalog and accounts

The seed uses 12 product families and eight editions, producing 96 stable product IDs in three categories. The first edition follows the family order in seed.ts. Each subsequent edition adds Rp17,500 to its base price. IDs divisible by 11 start out of stock. Other IDs divisible by 7 start with two units. Remaining stock follows a deterministic arithmetic formula. Search is a case-insensitive literal substring over name and description. Price filters are inclusive. Price ties use ascending product ID.

Seed inserts one local customer and administrator. Email addresses use the reserved .test suffix. Registration always creates a customer. Passwords use salted scrypt and each stored session contains only a SHA-256 digest of 32 random bytes. The HttpOnly, SameSite=Strict cookie lasts eight real hours. Local HTTP runs on loopback. The account command is private local setup output. Never include it in an evidence artifact.

## Prices, stock and shipping

Prices and all intermediate money amounts are whole Indonesian rupiah. A cart line holds 1–10 units. Adding increments the existing quantity; updating replaces it. An item in a cart does not reserve stock. The API looks up current prices on each read and rechecks stock at checkout. Order items snapshot the name, price and quantity.

Subtotal is the sum of unit price times quantity. Apply one coupon to eligible merchandise, flooring percentage results to whole rupiah. Limit the discount to the eligible value and any cap. Shipping is zero for an empty cart or a discounted merchandise balance of at least Rp500,000. Otherwise shipping is Rp20,000. Final total equals subtotal minus discount plus shipping.

| Code | Rule | Minimum eligible spend | Cap | Last valid date |
| --- | --- | ---: | ---: | --- |
| DESK10 | 10% of all merchandise | 200,000 | 50,000 | 2030-12-31 |
| TAKE25 | Fixed 25,000 | 100,000 | Eligible value | 2030-12-31 |
| OFFICE15 | 15% of Office merchandise | 100,000 in Office | 45,000 | 2030-12-31 |
| ARCHIVE | Fixed 10,000 | Positive merchandise value | Eligible value | 2024-12-31 |

The default business date is 2026-01-15 UTC. Set LAB_DATE to an ISO calendar date to exercise coupon boundaries. The expiration date is inclusive. Order timestamps and session expiration use real time. UNKNOWN is a reproducibly invalid code. One base Field Notebook is below the TAKE25 minimum. Two Arc Wireless Headphones yield a subtotal of 850,000, a capped DESK10 discount of 50,000, free shipping and a total of 800,000.

The API rejects an ineligible coupon on application. If a cart edit makes an applied coupon ineligible, the cart displays the reason, quotes zero discount and requires removal or a qualifying change before checkout. Removing the last item clears the coupon.

## Checkout and recovery

Review sends back an API-generated SHA-256 quote for ordered line IDs, quantities, prices, coupon and totals. The request includes a UUID Idempotency-Key and the delivery fields, quote and payment outcome. Key scope is the signed-in user. A key replay with the same canonical payload returns the original outcome, even after the cart was cleared. Reuse with a different payload returns 409. A stale quote or insufficient stock prevents commitment. A fresh user intention uses a fresh key.

BEGIN IMMEDIATE serializes checkout writers before reading state. A success saves the order and item snapshots, conditionally decrements each stock value, clears the cart and writes the simulated payment and retry record in one commit. A decline commits only the payment simulation and retry record, returns 402, and leaves the cart and inventory intact. Other errors roll back the transaction. Replaying a success returns 200 instead of the initial 201. Each order has a random UUID. The browser retains an unresolved attempt in sessionStorage for same-tab recovery.

Use only fictional delivery details such as Test Shopper, 10 Example Lane, Demo City. The simulator accepts success or decline and has no card fields. No delivery or real payment is initiated.

Administrative stock PATCH replaces the absolute count in a transaction. A later replacement may overwrite an earlier value. The contract has no stock increment or optimistic version precondition. An acceptance or rejection racing an edit must be consistent with a possible serialized order. Stock conflicts roll back the retry record. A recorded payment decline preserves its original outcome on same-key replay. [Executed boundary and contention scenarios](advanced-quality.md)
