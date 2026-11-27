CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('customer','admin'))
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
 digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, category_id INTEGER NOT NULL REFERENCES categories(id),
 description TEXT NOT NULL, art TEXT NOT NULL, price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 100000000),
 stock INTEGER NOT NULL CHECK(stock BETWEEN 0 AND 100000)
) STRICT;
CREATE INDEX IF NOT EXISTS products_category_price ON products(category_id, price, id);
CREATE TABLE IF NOT EXISTS coupons (
 code TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('fixed','percent')), value INTEGER NOT NULL CHECK(value>0),
 minimum INTEGER NOT NULL CHECK(minimum>=0), cap INTEGER CHECK(cap>=0),
 category_id INTEGER REFERENCES categories(id), expires_on TEXT NOT NULL,
 CHECK(kind='fixed' OR value<=100)
) STRICT;
CREATE TABLE IF NOT EXISTS carts (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, coupon TEXT REFERENCES coupons(code)
) STRICT;
CREATE TABLE IF NOT EXISTS cart_items (
 user_id INTEGER NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE, product_id INTEGER NOT NULL REFERENCES products(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10), PRIMARY KEY(user_id,product_id)
) STRICT;
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
 recipient TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL, coupon TEXT REFERENCES coupons(code),
 subtotal INTEGER NOT NULL CHECK(subtotal>0), discount INTEGER NOT NULL CHECK(discount BETWEEN 0 AND subtotal),
 shipping INTEGER NOT NULL CHECK(shipping>=0), total INTEGER NOT NULL CHECK(total=subtotal-discount+shipping)
) STRICT;
CREATE INDEX IF NOT EXISTS orders_user_time ON orders(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS order_items (
 order_id TEXT NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL REFERENCES products(id), name TEXT NOT NULL,
 price INTEGER NOT NULL CHECK(price>0), quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 PRIMARY KEY(order_id,product_id)
) STRICT;
CREATE TABLE IF NOT EXISTS payment_simulations (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), order_id TEXT UNIQUE REFERENCES orders(id),
 outcome TEXT NOT NULL CHECK(outcome IN ('success','decline')), amount INTEGER NOT NULL CHECK(amount>=0),
 CHECK((outcome='success')=(order_id IS NOT NULL))
) STRICT;
CREATE TABLE IF NOT EXISTS idempotency_records (
 user_id INTEGER NOT NULL REFERENCES users(id), key TEXT NOT NULL, fingerprint TEXT NOT NULL,
 payment_id INTEGER NOT NULL UNIQUE REFERENCES payment_simulations(id), PRIMARY KEY(user_id,key)
) STRICT;
