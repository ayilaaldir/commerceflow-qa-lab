import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { checkLocalFile, transaction, type Database } from "./db.ts";
import { passwordHash } from "./auth.ts";
export const customerEmail = "customer@commerceflow.test";
export const adminEmail = "admin@commerceflow.test";
export function localPasswords(target: "dev" | "test", allowCreate = true) {
  const path = checkLocalFile(target + "-accounts.json");
  if (!existsSync(path)) {
    if (!allowCreate)
      throw new Error(
        "The local password file is missing. Restore it or explicitly reset this synthetic database.",
      );
    const passwords = {
      customer: randomBytes(15).toString("base64url"),
      admin: randomBytes(15).toString("base64url"),
    };
    try {
      writeFileSync(path, JSON.stringify(passwords), {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return JSON.parse(readFileSync(path, "utf8")) as {
    customer: string;
    admin: string;
  };
}
const families = [
  [
    "Arc Wireless Headphones",
    "headphones",
    1,
    425000,
    "Cushioned over-ear listening with a folding headband.",
  ],
  [
    "Forma Mechanical Keyboard",
    "keyboard",
    1,
    685000,
    "A compact keyboard with tactile switches and sculpted keycaps.",
  ],
  [
    "Orbit Desk Lamp",
    "lamp",
    2,
    315000,
    "A focused pool of light with an adjustable shade.",
  ],
  [
    "Transit Everyday Tote",
    "tote",
    3,
    145000,
    "Structured carry handles and a roomy interior for daily essentials.",
  ],
  [
    "Pebble Wireless Mouse",
    "mouse",
    1,
    185000,
    "A contoured wireless mouse for everyday desk work.",
  ],
  [
    "Pulse Desktop Speaker",
    "speaker",
    1,
    375000,
    "Compact desktop audio in a fabric-faced enclosure.",
  ],
  [
    "Plane Desk Mat",
    "deskmat",
    2,
    165000,
    "A soft writing surface with a finished edge.",
  ],
  [
    "Field Notebook",
    "notebook",
    2,
    75000,
    "A lay-flat notebook for sketches and meeting notes.",
  ],
  [
    "Rise Laptop Stand",
    "stand",
    2,
    285000,
    "An angled metal support for a more comfortable display height.",
  ],
  [
    "Drift Travel Bottle",
    "bottle",
    3,
    125000,
    "A reusable bottle with a leak-resistant screw lid.",
  ],
  [
    "Dial Table Clock",
    "clock",
    3,
    195000,
    "An easy-to-read analog clock with a compact base.",
  ],
  [
    "Grid Desk Organizer",
    "organizer",
    2,
    95000,
    "Divided storage for pens and small desk accessories.",
  ],
] as const;
const editions = [
  "",
  " Mini",
  " Plus",
  " Studio",
  " Pro",
  " Air",
  " Flex",
  " Max",
];
export function seed(
  db: Database,
  passwords: { customer: string; admin: string },
) {
  const populate = () => {
    if (db.prepare("SELECT 1 FROM categories LIMIT 1").get()) return false;
    const category = db.prepare("INSERT INTO categories VALUES (?,?)");
    ["Electronics", "Office", "Lifestyle"].forEach((name, i) =>
      category.run(i + 1, name),
    );
    const product = db.prepare("INSERT INTO products VALUES (?,?,?,?,?,?,?)");
    editions.forEach((edition, e) =>
      families.forEach(([base, art, categoryId, price, description], f) => {
        const id = e * families.length + f + 1;
        const stock =
          id % 11 === 0 ? 0 : id % 7 === 0 ? 2 : 12 + ((id * 13) % 41);
        product.run(
          id,
          base + edition,
          categoryId,
          description,
          art,
          price + e * 17500,
          stock,
        );
      }),
    );
    db.exec(`INSERT INTO coupons VALUES
      ('DESK10','percent',10,200000,50000,NULL,'2030-12-31'),
      ('TAKE25','fixed',25000,100000,NULL,NULL,'2030-12-31'),
      ('OFFICE15','percent',15,100000,45000,2,'2030-12-31'),
      ('ARCHIVE','fixed',10000,0,NULL,NULL,'2024-12-31');`);
    const add = db.prepare(
      "INSERT INTO users(email,password_hash,role) VALUES (?,?,?)",
    );
    for (const role of ["customer", "admin"] as const) {
      const result = add.run(
        role === "customer" ? customerEmail : adminEmail,
        passwordHash(passwords[role]),
        role,
      );
      db.prepare("INSERT INTO carts(user_id) VALUES (?)").run(
        result.lastInsertRowid,
      );
    }
    return true;
  };
  return db.isTransaction ? populate() : transaction(db, populate);
}
