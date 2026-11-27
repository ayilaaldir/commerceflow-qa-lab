import { openDatabase, transaction } from "../apps/api/src/db.ts";
import { passwordMatches } from "../apps/api/src/auth.ts";
import {
  seed,
  localPasswords,
  adminEmail,
  customerEmail,
} from "../apps/api/src/seed.ts";
const [command, target = "dev", ...extra] = process.argv.slice(2);
if (
  !["init", "seed", "reset", "accounts"].includes(command) ||
  !["dev", "test"].includes(target) ||
  extra.length
)
  throw new Error("Usage: database.ts init|seed|reset|accounts [dev|test]");
if (command === "reset" && process.argv.length !== 4)
  throw new Error(
    "Reset requires the explicit synthetic database name dev or test.",
  );
const scope = target as "dev" | "test";
const db = openDatabase(scope);
try {
  if (command === "reset") {
    const passwords = localPasswords(scope);
    transaction(db, () => {
      for (const name of [
        "idempotency_records",
        "payment_simulations",
        "order_items",
        "orders",
        "cart_items",
        "carts",
        "sessions",
        "users",
        "coupons",
        "products",
        "categories",
      ])
        db.exec("DELETE FROM " + name);
      seed(db, passwords);
    });
  }
  if (command === "seed" || command === "accounts") {
    const hasSeed = Boolean(
      db.prepare("SELECT 1 FROM categories LIMIT 1").get(),
    );
    const passwords = localPasswords(scope, !hasSeed);
    seed(db, passwords);
    if (command === "accounts") {
      for (const [email, password] of [
        [customerEmail, passwords.customer],
        [adminEmail, passwords.admin],
      ]) {
        const row = db
          .prepare("SELECT password_hash FROM users WHERE email=?")
          .get(email);
        if (!row || !passwordMatches(password, String(row.password_hash)))
          throw new Error(
            "Local account file and database do not match. Restore the matching file or explicitly reset this synthetic database.",
          );
      }
      console.log(
        "Private synthetic local credentials. Exclude this output from evidence.",
      );
      console.log(customerEmail, passwords.customer);
      console.log(adminEmail, passwords.admin);
    }
  }
  console.log("Local " + scope + " database: " + command + " finished.");
} finally {
  db.close();
}
