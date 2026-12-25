-- MySQL 8.4 Test Seed Schema for FerroDB Live Integration Tests

USE ferrodb_test;

-- Departments
CREATE TABLE departments (
    department_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    location VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

-- Employees (with self-referencing FK reports_to -> employee_id)
CREATE TABLE employees (
    employee_id INT AUTO_INCREMENT PRIMARY KEY,
    first_name VARCHAR(60) NOT NULL,
    last_name VARCHAR(60) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    department_id INT NOT NULL,
    reports_to INT NULL,
    salary DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    hired_at DATE NOT NULL,
    CONSTRAINT fk_emp_dept FOREIGN KEY (department_id) REFERENCES departments(department_id) ON DELETE RESTRICT,
    CONSTRAINT fk_emp_reports_to FOREIGN KEY (reports_to) REFERENCES employees(employee_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Customers
CREATE TABLE customers (
    customer_id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    country VARCHAR(60) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Products
CREATE TABLE products (
    product_id INT AUTO_INCREMENT PRIMARY KEY,
    sku VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(60) NOT NULL,
    unit_price DECIMAL(10, 2) NOT NULL,
    stock_qty INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

-- Orders
CREATE TABLE orders (
    order_id INT AUTO_INCREMENT PRIMARY KEY,
    customer_id INT NOT NULL,
    employee_id INT NULL,
    order_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(30) NOT NULL DEFAULT 'pending',
    total_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_orders_employee FOREIGN KEY (employee_id) REFERENCES employees(employee_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Order Items (composite PK + multi-FKs)
CREATE TABLE order_items (
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(10, 2) NOT NULL,
    PRIMARY KEY (order_id, product_id),
    CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(order_id) ON DELETE CASCADE,
    CONSTRAINT fk_oi_product FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Audit Log
CREATE TABLE audit_log (
    audit_id INT AUTO_INCREMENT PRIMARY KEY,
    table_name VARCHAR(64) NOT NULL,
    action VARCHAR(20) NOT NULL,
    record_id INT NULL,
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    details TEXT
) ENGINE=InnoDB;

-- Indexes
CREATE INDEX idx_employees_dept ON employees(department_id);
CREATE INDEX idx_employees_reports_to ON employees(reports_to);
CREATE INDEX idx_customers_country ON customers(country);
CREATE INDEX idx_products_category ON products(category);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_orders_status ON orders(status);

-- Trigger on orders
DELIMITER //
CREATE TRIGGER trg_orders_audit
AFTER INSERT ON orders
FOR EACH ROW
BEGIN
    INSERT INTO audit_log (table_name, action, record_id, details)
    VALUES ('orders', 'INSERT', NEW.order_id, CONCAT('status=', NEW.status, ', total=', NEW.total_amount));
END //
DELIMITER ;

-- View: Employee Sales Summary
CREATE OR REPLACE VIEW v_employee_sales AS
SELECT
    e.employee_id,
    CONCAT(e.first_name, ' ', e.last_name) AS employee_name,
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
