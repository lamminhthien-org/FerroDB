-- Realistic Market, Product & Phone Price Analytics Demo Schema for FerroLensDB
-- Tables: market_prices, product_prices, phone_prices

DROP TABLE IF EXISTS market_prices;
DROP TABLE IF EXISTS product_prices;
DROP TABLE IF EXISTS phone_prices;

-- 1. Giá cả thị trường (Commodity & Market Prices)
CREATE TABLE market_prices (
    id SERIAL PRIMARY KEY,
    month VARCHAR(7) NOT NULL,
    commodity VARCHAR(64) NOT NULL,
    region VARCHAR(32) NOT NULL,
    unit VARCHAR(32) NOT NULL,
    avg_price NUMERIC(14, 2) NOT NULL,
    volume_traded NUMERIC(14, 2) NOT NULL
);

INSERT INTO market_prices (month, commodity, region, unit, avg_price, volume_traded) VALUES
('2026-01', 'Vang SJC', 'Mien Nam', 'Trieu VND/luong', 86.50, 1250),
('2026-01', 'Vang SJC', 'Mien Bac', 'Trieu VND/luong', 86.80, 1180),
('2026-01', 'Xang RON 95', 'Mien Nam', 'Nghin VND/lit', 21.40, 48500),
('2026-01', 'Xang RON 95', 'Mien Bac', 'Nghin VND/lit', 21.60, 43200),
('2026-01', 'Ca phe Robusta', 'Mien Nam', 'Nghin VND/kg', 118.50, 9600),
('2026-01', 'Gao ST25', 'Mien Nam', 'Nghin VND/kg', 34.00, 18400),
('2026-02', 'Vang SJC', 'Mien Nam', 'Trieu VND/luong', 88.20, 1410),
('2026-02', 'Vang SJC', 'Mien Bac', 'Trieu VND/luong', 88.50, 1320),
('2026-02', 'Xang RON 95', 'Mien Nam', 'Nghin VND/lit', 22.10, 50100),
('2026-02', 'Xang RON 95', 'Mien Bac', 'Nghin VND/lit', 22.30, 45100),
('2026-02', 'Ca phe Robusta', 'Mien Nam', 'Nghin VND/kg', 124.00, 10200),
('2026-02', 'Gao ST25', 'Mien Nam', 'Nghin VND/kg', 34.50, 19100),
('2026-03', 'Vang SJC', 'Mien Nam', 'Trieu VND/luong', 91.40, 1680),
('2026-03', 'Vang SJC', 'Mien Bac', 'Trieu VND/luong', 91.70, 1590),
('2026-03', 'Xang RON 95', 'Mien Nam', 'Nghin VND/lit', 22.85, 52300),
('2026-03', 'Xang RON 95', 'Mien Bac', 'Nghin VND/lit', 23.05, 47600),
('2026-03', 'Ca phe Robusta', 'Mien Nam', 'Nghin VND/kg', 129.50, 11400),
('2026-03', 'Gao ST25', 'Mien Nam', 'Nghin VND/kg', 35.20, 20500),
('2026-04', 'Vang SJC', 'Mien Nam', 'Trieu VND/luong', 93.10, 1520),
('2026-04', 'Vang SJC', 'Mien Bac', 'Trieu VND/luong', 93.40, 1470),
('2026-04', 'Xang RON 95', 'Mien Nam', 'Nghin VND/lit', 21.95, 51200),
('2026-04', 'Xang RON 95', 'Mien Bac', 'Nghin VND/lit', 22.15, 46900),
('2026-04', 'Ca phe Robusta', 'Mien Nam', 'Nghin VND/kg', 132.00, 10800),
('2026-04', 'Gao ST25', 'Mien Nam', 'Nghin VND/kg', 35.80, 19900);

-- 2. Giá cả sản phẩm bán lẻ (Retail Product Prices)
CREATE TABLE product_prices (
    id SERIAL PRIMARY KEY,
    quarter VARCHAR(10) NOT NULL,
    category VARCHAR(48) NOT NULL,
    channel VARCHAR(48) NOT NULL,
    product_name VARCHAR(96) NOT NULL,
    cost_price_vnd NUMERIC(14, 0) NOT NULL,
    retail_price_vnd NUMERIC(14, 0) NOT NULL,
    units_sold INTEGER NOT NULL
);

INSERT INTO product_prices (quarter, category, channel, product_name, cost_price_vnd, retail_price_vnd, units_sold) VALUES
('2026-Q1', 'Gia dung', 'Sieu thi', 'Noi chien khong dau 6L', 1450000, 2190000, 420),
('2026-Q1', 'Gia dung', 'Online', 'Noi chien khong dau 6L', 1450000, 1990000, 680),
('2026-Q1', 'Dien tu', 'Sieu thi', 'Tai nghe Bluetooth ANC', 1800000, 2790000, 310),
('2026-Q1', 'Dien tu', 'Online', 'Tai nghe Bluetooth ANC', 1800000, 2490000, 590),
('2026-Q1', 'Thuc pham', 'Sieu thi', 'Sua tuoi Organic thung 48 hop', 360000, 465000, 1850),
('2026-Q1', 'Thuc pham', 'Online', 'Sua tuoi Organic thung 48 hop', 360000, 445000, 1420),
('2026-Q2', 'Gia dung', 'Sieu thi', 'May loc khong khi HEPA', 2600000, 3690000, 390),
('2026-Q2', 'Gia dung', 'Online', 'May loc khong khi HEPA', 2600000, 3390000, 740),
('2026-Q2', 'Dien tu', 'Sieu thi', 'Loa di dong chong nuoc', 1250000, 1890000, 460),
('2026-Q2', 'Dien tu', 'Online', 'Loa di dong chong nuoc', 1250000, 1690000, 810),
('2026-Q2', 'Thuc pham', 'Sieu thi', 'Ca phe hat rang xay 1kg', 195000, 295000, 1620),
('2026-Q2', 'Thuc pham', 'Online', 'Ca phe hat rang xay 1kg', 195000, 275000, 1940);

-- 3. Giá cả điện thoại (Smartphone Market Prices)
CREATE TABLE phone_prices (
    id SERIAL PRIMARY KEY,
    month VARCHAR(7) NOT NULL,
    brand VARCHAR(32) NOT NULL,
    model VARCHAR(64) NOT NULL,
    storage VARCHAR(16) NOT NULL,
    retailer VARCHAR(48) NOT NULL,
    list_price_vnd NUMERIC(14, 0) NOT NULL,
    promo_price_vnd NUMERIC(14, 0) NOT NULL,
    units_sold INTEGER NOT NULL
);

INSERT INTO phone_prices (month, brand, model, storage, retailer, list_price_vnd, promo_price_vnd, units_sold) VALUES
('2026-01', 'Apple', 'iPhone 16 Pro Max', '256GB', 'The Gioi Di Dong', 34990000, 33490000, 820),
('2026-01', 'Apple', 'iPhone 16 Pro Max', '256GB', 'CellphoneS', 34990000, 32990000, 760),
('2026-01', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'The Gioi Di Dong', 33990000, 31490000, 690),
('2026-01', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'FPT Shop', 33990000, 31990000, 540),
('2026-01', 'Xiaomi', 'Xiaomi 15 Ultra', '512GB', 'CellphoneS', 29990000, 27990000, 410),
('2026-01', 'OPPO', 'Find X8 Pro', '512GB', 'The Gioi Di Dong', 29990000, 28490000, 360),
('2026-02', 'Apple', 'iPhone 16 Pro Max', '256GB', 'The Gioi Di Dong', 34990000, 32990000, 790),
('2026-02', 'Apple', 'iPhone 16 Pro Max', '256GB', 'CellphoneS', 34990000, 32490000, 810),
('2026-02', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'The Gioi Di Dong', 33990000, 30990000, 720),
('2026-02', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'FPT Shop', 33990000, 31290000, 580),
('2026-02', 'Xiaomi', 'Xiaomi 15 Ultra', '512GB', 'CellphoneS', 29990000, 27490000, 450),
('2026-02', 'OPPO', 'Find X8 Pro', '512GB', 'The Gioi Di Dong', 29990000, 27990000, 390),
('2026-03', 'Apple', 'iPhone 16 Pro Max', '256GB', 'The Gioi Di Dong', 34990000, 32290000, 860),
('2026-03', 'Apple', 'iPhone 16 Pro Max', '256GB', 'CellphoneS', 34990000, 31890000, 890),
('2026-03', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'The Gioi Di Dong', 33990000, 29990000, 780),
('2026-03', 'Samsung', 'Galaxy S25 Ultra', '256GB', 'FPT Shop', 33990000, 30490000, 610),
('2026-03', 'Xiaomi', 'Xiaomi 15 Ultra', '512GB', 'CellphoneS', 29990000, 26990000, 490),
('2026-03', 'OPPO', 'Find X8 Pro', '512GB', 'The Gioi Di Dong', 29990000, 27490000, 420);
