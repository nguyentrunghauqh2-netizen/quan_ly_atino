CREATE TABLE pending_orders(
 id INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
 code TEXT UNIQUE NOT NULL, customer INTEGER REFERENCES customers(id),
 created INTEGER NOT NULL, items TEXT NOT NULL, total INTEGER NOT NULL CHECK(total>0),
 delivery TEXT NOT NULL, payment TEXT NOT NULL DEFAULT 'COD', status TEXT NOT NULL DEFAULT 'pending', shipping_fee INTEGER CHECK(shipping_fee>=0));
CREATE TABLE address_book(
 id INTEGER PRIMARY KEY AUTOINCREMENT,customer INTEGER NOT NULL REFERENCES customers(id),
 delivery TEXT NOT NULL,preferred INTEGER NOT NULL DEFAULT 0 CHECK(preferred IN(0,1)));
CREATE TABLE cancelled_legacy(order_id INTEGER PRIMARY KEY REFERENCES orders(id),cancelled_at INTEGER NOT NULL);
CREATE TABLE "orders"(id INTEGER PRIMARY KEY, customer INTEGER REFERENCES customers(id), created INTEGER NOT NULL, items TEXT NOT NULL);
CREATE TABLE customers(id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT UNIQUE, name TEXT NOT NULL,
 birthday TEXT NOT NULL DEFAULT '',salt TEXT NOT NULL,digest TEXT NOT NULL,email TEXT COLLATE NOCASE UNIQUE,
 registered_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%S','now','+7 hours')),CHECK(phone IS NOT NULL OR email IS NOT NULL));
