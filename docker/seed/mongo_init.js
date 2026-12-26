// Seed script for FerroLensDB MongoDB / DocumentDB integration testing
db = db.getSiblingDB("ferrodb_test");

db.users.insertMany([
  {
    user_id: 1,
    name: "Alice Nguyen",
    email: "alice@example.com",
    age: 29,
    tier: "gold",
    status: "active",
    address: { city: "Ho Chi Minh", country: "VN" },
    tags: ["vip", "early-adopter"],
    created_at: new Date("2025-01-10T08:00:00Z"),
  },
  {
    user_id: 2,
    name: "Bob Tran",
    email: "bob@gmail.com",
    age: 35,
    tier: "silver",
    status: "active",
    address: { city: "Hanoi", country: "VN" },
    tags: ["newsletter"],
    created_at: new Date("2025-02-15T10:30:00Z"),
  },
  {
    user_id: 3,
    name: "Charlie Le",
    email: "charlie@example.com",
    age: 22,
    tier: "bronze",
    status: "inactive",
    address: { city: "Da Nang", country: "VN" },
    tags: [],
    created_at: new Date("2025-03-01T14:20:00Z"),
  },
  {
    user_id: 4,
    name: "Diana Pham",
    email: "diana@gmail.com",
    age: 41,
    tier: "gold",
    status: "active",
    address: { city: "Hanoi", country: "VN" },
    tags: ["vip", "enterprise"],
    created_at: new Date("2025-04-05T09:15:00Z"),
  },
  {
    user_id: 5,
    name: "Ethan Vo",
    email: "ethan@corp.io",
    age: 27,
    tier: "silver",
    status: "active",
    address: { city: "Ho Chi Minh", country: "VN" },
    tags: ["beta"],
    created_at: new Date("2025-05-12T16:45:00Z"),
  },
]);

db.products.insertMany([
  { sku: "LAPTOP-01", name: "MacBook Pro 16", category: "electronics", price: 2499.0, stock: 12 },
  { sku: "PHONE-01", name: "iPhone 16 Pro", category: "electronics", price: 1199.0, stock: 34 },
  { sku: "DESK-01", name: "Standing Desk", category: "furniture", price: 549.5, stock: 8 },
  { sku: "CHAIR-01", name: "Ergonomic Chair", category: "furniture", price: 399.0, stock: 20 },
  { sku: "BOOK-01", name: "Designing Data-Intensive Apps", category: "books", price: 45.0, stock: 100 },
]);

db.orders.insertMany([
  { order_id: 101, user_id: 1, sku: "LAPTOP-01", quantity: 1, total: 2499.0, status: "paid", created_at: new Date("2025-06-01T10:00:00Z") },
  { order_id: 102, user_id: 1, sku: "BOOK-01", quantity: 2, total: 90.0, status: "paid", created_at: new Date("2025-06-02T11:00:00Z") },
  { order_id: 103, user_id: 2, sku: "PHONE-01", quantity: 1, total: 1199.0, status: "paid", created_at: new Date("2025-06-03T12:00:00Z") },
  { order_id: 104, user_id: 4, sku: "DESK-01", quantity: 1, total: 549.5, status: "shipped", created_at: new Date("2025-06-04T13:00:00Z") },
  { order_id: 105, user_id: 4, sku: "CHAIR-01", quantity: 2, total: 798.0, status: "paid", created_at: new Date("2025-06-05T14:00:00Z") },
  { order_id: 106, user_id: 5, sku: "BOOK-01", quantity: 3, total: 135.0, status: "pending", created_at: new Date("2025-06-06T15:00:00Z") },
]);

db.users.createIndex({ email: 1 }, { unique: true, name: "idx_users_email" });
db.orders.createIndex({ user_id: 1, status: 1 }, { name: "idx_orders_user_status" });
db.products.createIndex({ sku: 1 }, { unique: true, name: "idx_products_sku" });
