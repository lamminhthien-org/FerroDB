-- PostgreSQL 17 Test Seed Schema for FerroDB Live Integration Tests

-- Install selected extensions (leave pgcrypto uninstalled for install/update/drop tests)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Custom sequence
CREATE SEQUENCE IF NOT EXISTS invoice_num_seq START WITH 1000 INCREMENT BY 1;

-- Departments
CREATE TABLE departments (
    department_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    location VARCHAR(100) NOT NULL
);

-- Employees (with self-referencing FK reports_to -> employee_id)
CREATE TABLE employees (
    employee_id SERIAL PRIMARY KEY,
    first_name VARCHAR(60) NOT NULL,
    last_name VARCHAR(60) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    department_id INT NOT NULL REFERENCES departments(department_id) ON DELETE RESTRICT,
    reports_to INT REFERENCES employees(employee_id) ON DELETE SET NULL,
    salary NUMERIC(10, 2) NOT NULL DEFAULT 0,
    hired_at DATE NOT NULL DEFAULT CURRENT_DATE
);

-- Customers
CREATE TABLE customers (
    customer_id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    country VARCHAR(60) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Products
CREATE TABLE products (
    product_id SERIAL PRIMARY KEY,
    sku VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(60) NOT NULL,
    unit_price NUMERIC(10, 2) NOT NULL,
    stock_qty INT NOT NULL DEFAULT 0
);

-- Orders
CREATE TABLE orders (
    order_id SERIAL PRIMARY KEY,
    customer_id INT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
    employee_id INT REFERENCES employees(employee_id) ON DELETE SET NULL,
    order_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
);

-- Order Items (composite PK + multi-FKs)
CREATE TABLE order_items (
    order_id INT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
    product_id INT NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT,
    quantity INT NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10, 2) NOT NULL,
    PRIMARY KEY (order_id, product_id)
);

-- Audit Log
CREATE TABLE audit_log (
    audit_id SERIAL PRIMARY KEY,
    table_name VARCHAR(64) NOT NULL,
    action VARCHAR(20) NOT NULL,
    record_id INT,
    changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    details TEXT
);

-- Indexes
CREATE INDEX idx_employees_dept ON employees(department_id);
CREATE INDEX idx_employees_reports_to ON employees(reports_to);
CREATE INDEX idx_customers_country ON customers(country);
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_status ON orders(status);

-- Trigger function & trigger on orders
CREATE OR REPLACE FUNCTION fn_orders_audit() RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO audit_log (table_name, action, record_id, details)
    VALUES ('orders', TG_OP, NEW.order_id, 'status=' || NEW.status || ', total=' || NEW.total_amount);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_orders_audit
AFTER INSERT OR UPDATE ON orders
FOR EACH ROW
EXECUTE FUNCTION fn_orders_audit();

-- View: Employee Sales Summary
CREATE OR REPLACE VIEW v_employee_sales AS
SELECT
    e.employee_id,
    e.first_name || ' ' || e.last_name AS employee_name,
    d.name AS department_name,
    COUNT(o.order_id) AS order_count,
    COALESCE(SUM(o.total_amount), 0) AS total_sales
FROM employees e
JOIN departments d ON d.department_id = e.department_id
LEFT JOIN orders o ON o.employee_id = e.employee_id
GROUP BY e.employee_id, e.first_name, e.last_name, d.name;

-- Seed Data
INSERT INTO departments (name, location) VALUES
    ('Engineering', 'San Francisco'),
    ('Sales', 'New York'),
    ('Support', 'Austin');

INSERT INTO employees (first_name, last_name, email, department_id, reports_to, salary, hired_at) VALUES
    ('Alice', 'Chen', 'alice.chen@example.com', 1, NULL, 185000.00, '2021-03-15'),
    ('Bob', 'Martinez', 'bob.martinez@example.com', 2, 1, 140000.00, '2022-06-01'),
    ('Carol', 'Nguyen', 'carol.nguyen@example.com', 2, 2, 115000.00, '2023-01-10'),
    ('David', 'Kim', 'david.kim@example.com', 3, 1, 105000.00, '2023-08-20');

INSERT INTO customers (full_name, email, country) VALUES
    ('Acme Corp', 'billing@acme.example.com', 'USA'),
    ('Nordic Labs', 'ops@nordiclabs.example.com', 'Sweden'),
    ('Sakura Systems', 'finance@sakura.example.com', 'Japan'),
    ('Maple Cloud', 'accounts@maplecloud.example.com', 'Canada');

INSERT INTO products (sku, name, category, unit_price, stock_qty) VALUES
    ('SKU-1001', 'Enterprise DB License', 'Software', 1200.00, 50),
    ('SKU-1002', 'Cloud Backup Addon', 'Software', 350.00, 200),
    ('SKU-2001', 'NVMe Storage Array', 'Hardware', 2400.00, 15),
    ('SKU-3001', '24/7 Support Plan', 'Services', 500.00, 100);

INSERT INTO orders (customer_id, employee_id, status, total_amount) VALUES
    (1, 2, 'completed', 1550.00),
    (2, 3, 'completed', 2400.00),
    (3, 2, 'pending', 1700.00),
    (4, 3, 'shipped', 850.00);

INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
    (1, 1, 1, 1200.00),
    (1, 2, 1, 350.00),
    (2, 3, 1, 2400.00),
    (3, 1, 1, 1200.00),
    (3, 4, 1, 500.00),
    (4, 2, 1, 350.00),
    (4, 4, 1, 500.00);
