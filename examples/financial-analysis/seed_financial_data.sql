-- ============================================================================
-- FerroLensDB - Financial Analysis Test Dataset Seed Script
-- Compatible with SQLite 3 & PostgreSQL 15+
-- ============================================================================

DROP TABLE IF EXISTS equity_portfolio;
DROP TABLE IF EXISTS credit_risk_loans;
DROP TABLE IF EXISTS financial_transactions;
DROP TABLE IF EXISTS quarterly_financials;

-- 1. Equity Portfolio Holdings (Alpha, Valuation & Risk Screening)
CREATE TABLE equity_portfolio (
    holding_id INTEGER PRIMARY KEY,
    ticker VARCHAR(12) NOT NULL,
    company_name VARCHAR(100) NOT NULL,
    sector VARCHAR(50) NOT NULL,
    region VARCHAR(30) NOT NULL,
    quantity INTEGER NOT NULL,
    avg_cost NUMERIC(12, 2) NOT NULL,
    market_price NUMERIC(12, 2) NOT NULL,
    market_value NUMERIC(14, 2) NOT NULL,
    unrealized_pnl NUMERIC(14, 2) NOT NULL,
    pnl_pct NUMERIC(8, 2) NOT NULL,
    pe_ratio NUMERIC(8, 2),
    dividend_yield NUMERIC(6, 2) NOT NULL,
    risk_rating VARCHAR(16) NOT NULL,
    analyst_signal VARCHAR(16) NOT NULL,
    audit_note VARCHAR(200)
);

INSERT INTO equity_portfolio VALUES
(1,  'NVDA',  'NVIDIA Corp',             'Technology',      'US',   1200,  82.50,  138.40, 166080.00,  67080.00,  67.76, 52.4, 0.03, 'HIGH',     'STRONG_BUY', 'AI datacenter momentum'),
(2,  'MSFT',  'Microsoft Corp',          'Technology',      'US',    450, 365.00,  428.50, 192825.00,  28575.00,  17.40, 34.8, 0.72, 'LOW',      'BUY',        NULL),
(3,  'AAPL',  'Apple Inc',               'Technology',      'US',    600, 188.00,  224.10, 134460.00,  21660.00,  19.20, 31.2, 0.48, 'LOW',      'HOLD',       NULL),
(4,  'JPM',   'JPMorgan Chase & Co',     'Financials',      'US',    500, 172.00,  214.80, 107400.00,  21400.00,  24.88, 12.1, 2.35, 'LOW',      'STRONG_BUY', 'Strong NII & capital ratio'),
(5,  'TSLA',  'Tesla Inc',               'Consumer Disc',   'US',    400, 258.00,  218.50,  87400.00, -15800.00, -15.31, 68.5, 0.00, 'CRITICAL', 'SELL',       'Margin compression risk'),
(6,  'ASML',  'ASML Holding NV',         'Technology',      'EU',    110, 810.00,  945.00, 103950.00,  14850.00,  16.67, 42.1, 0.78, 'MEDIUM',   'BUY',        NULL),
(7,  'BABA',  'Alibaba Group',           'Consumer Disc',   'APAC',  900,  96.00,   78.40,  70560.00, -15840.00, -18.33, 11.4, 1.25, 'HIGH',     'HOLD',       'Regulatory overhang'),
(8,  'XOM',   'Exxon Mobil Corp',        'Energy',          'US',    750, 104.00,  116.20,  87150.00,   9150.00,  11.73, 13.8, 3.30, 'LOW',      'HOLD',       NULL),
(9,  'LLY',   'Eli Lilly and Co',        'Healthcare',      'US',    140, 640.00,  892.00, 124880.00,  35280.00,  39.38, 84.2, 0.62, 'MEDIUM',   'STRONG_BUY', 'GLP-1 pipeline leader'),
(10, 'BA',    'Boeing Co',               'Industrials',     'US',    350, 212.00,  164.00,  57400.00, -16800.00, -22.64, NULL, 0.00, 'CRITICAL', 'SELL',       'Negative FCF & delivery delays'),
(11, 'TSM',   'Taiwan Semiconductor',    'Technology',      'APAC',  650, 128.00,  176.50, 114725.00,  31525.00,  37.89, 26.4, 1.45, 'MEDIUM',   'STRONG_BUY', 'Leading-edge foundry moat'),
(12, 'SAP',   'SAP SE',                  'Technology',      'EU',    300, 168.00,  210.40,  63120.00,  12720.00,  25.24, 38.9, 1.12, 'LOW',      'BUY',        NULL),
(13, 'INTC',  'Intel Corp',              'Technology',      'US',   1500,  38.50,   24.20,  36300.00, -21450.00, -37.14, NULL, 0.00, 'CRITICAL', 'SELL',       'Foundry capex burn'),
(14, 'JNJ',   'Johnson & Johnson',       'Healthcare',      'US',    400, 158.00,  161.20,  64480.00,   1280.00,   2.03, 15.6, 3.10, 'LOW',      'HOLD',       NULL),
(15, 'HSBC',  'HSBC Holdings PLC',       'Financials',      'EU',   1800,  40.20,   44.80,  80640.00,   8280.00,  11.44,  7.9, 6.40, 'MEDIUM',   'BUY',        'High dividend yield');

-- 2. Credit Risk & Loan Portfolio (Delinquency, PD/LGD & Underwriting)
CREATE TABLE credit_risk_loans (
    loan_id INTEGER PRIMARY KEY,
    borrower_name VARCHAR(100) NOT NULL,
    industry VARCHAR(50) NOT NULL,
    principal_usd NUMERIC(14, 2) NOT NULL,
    interest_rate NUMERIC(5, 2) NOT NULL,
    dti_ratio NUMERIC(5, 2) NOT NULL,
    credit_score INTEGER NOT NULL,
    days_past_due INTEGER NOT NULL,
    risk_tier VARCHAR(16) NOT NULL,
    collateral_status VARCHAR(16) NOT NULL,
    reviewer_comment VARCHAR(200)
);

INSERT INTO credit_risk_loans VALUES
(101, 'Apex Logistics LLC',       'Transportation', 850000.00,  6.25, 0.32, 760,   0, 'PRIME',      'VERIFIED', NULL),
(102, 'Meridian Retail Group',    'Retail',         420000.00,  9.80, 0.58, 595,  45, 'SUBPRIME',   'PENDING',  'Q3 cashflow shortfall'),
(103, 'Vanguard BioLabs Inc',     'Healthcare',    1250000.00,  5.90, 0.28, 790,   0, 'PRIME',      'VERIFIED', NULL),
(104, 'Pacific Hospitality Corp', 'Hospitality',    680000.00, 11.50, 0.71, 540,  95, 'DEFAULT',    'MISSING',  'Escalate to workout desk'),
(105, 'Solaris Energy Partners',  'Energy',         950000.00,  7.40, 0.44, 685,  15, 'NEAR_PRIME', 'VERIFIED', 'Seasonal receivable lag'),
(106, 'Metro Construction Co',    'Real Estate',   1500000.00, 10.25, 0.64, 580,  62, 'SUBPRIME',   'PENDING',  'Covenant waiver requested'),
(107, 'Nordic Cloud Systems',     'Technology',     540000.00,  6.10, 0.25, 805,   0, 'PRIME',      'VERIFIED', NULL),
(108, 'Atlas Manufacturing Ltd',  'Industrials',    780000.00,  8.15, 0.49, 645,  32, 'NEAR_PRIME', 'VERIFIED', 'Monitor inventory turnover'),
(109, 'Crestview Foods Inc',      'Consumer',       310000.00, 12.10, 0.76, 515, 120, 'DEFAULT',    'MISSING',  'Legal notice issued'),
(110, 'Helios Fintech Corp',      'Financials',     620000.00,  7.85, 0.41, 705,   0, 'PRIME',      'VERIFIED', NULL),
(111, 'Redwood Timber Co',        'Materials',      490000.00,  9.40, 0.55, 610,  38, 'SUBPRIME',   'PENDING',  NULL),
(112, 'Summit MedTech LLC',       'Healthcare',     920000.00,  6.50, 0.34, 745,   0, 'PRIME',      'VERIFIED', NULL);

-- 3. AML / Fraud & Treasury Transaction Monitoring
CREATE TABLE financial_transactions (
    txn_id VARCHAR(20) PRIMARY KEY,
    account_id VARCHAR(20) NOT NULL,
    counterparty VARCHAR(100) NOT NULL,
    country VARCHAR(40) NOT NULL,
    txn_type VARCHAR(20) NOT NULL,
    amount_usd NUMERIC(14, 2) NOT NULL,
    fee_usd NUMERIC(10, 2) NOT NULL,
    risk_score INTEGER NOT NULL,
    compliance_status VARCHAR(20) NOT NULL,
    alert_reason VARCHAR(200),
    txn_date VARCHAR(20) NOT NULL
);

INSERT INTO financial_transactions VALUES
('TXN-9001', 'ACC-1042', 'Global Clearing House',   'US',          'WIRE',          125000.00,  45.00, 82, 'FLAGGED',      'Structuring pattern detected',   '2026-12-01'),
('TXN-9002', 'ACC-2019', 'EuroTrade GmbH',          'Germany',     'FX_SWAP',        48500.00,  22.50, 18, 'CLEARED',      NULL,                             '2026-12-02'),
('TXN-9003', 'ACC-3088', 'Offshore Holdings Ltd',   'Cayman',      'WIRE',          240000.00, 120.00, 94, 'BLOCKED',      'Sanctioned jurisdiction match',  '2026-12-03'),
('TXN-9004', 'ACC-1042', 'Apex Cloud Services',     'US',          'ACH',            12400.00,   2.50, 12, 'CLEARED',      NULL,                             '2026-12-04'),
('TXN-9005', 'ACC-4410', 'Nova Crypto Exchange',    'Singapore',   'CRYPTO_BRIDGE',  89000.00, 210.00, 76, 'UNDER_REVIEW', 'High-velocity bridge transfer',  '2026-12-05'),
('TXN-9006', 'ACC-5120', 'Tokyo Semiconductor KK',  'Japan',       'WIRE',           64200.00,  35.00, 25, 'CLEARED',      NULL,                             '2026-12-06'),
('TXN-9007', 'ACC-3088', 'Shell Logistics Corp',    'Panama',      'WIRE',          175000.00,  95.00, 91, 'BLOCKED',      'Beneficial owner mismatch',      '2026-12-07'),
('TXN-9008', 'ACC-6001', 'London Prime Brokers',    'UK',          'FX_SWAP',        53000.00,  28.00, 42, 'CLEARED',      NULL,                             '2026-12-08'),
('TXN-9009', 'ACC-4410', 'Zenith Digital Assets',   'UAE',         'CRYPTO_BRIDGE',  98500.00, 185.00, 88, 'FLAGGED',      'Unverified VASP counterparty',   '2026-12-09'),
('TXN-9010', 'ACC-7712', 'Midwest Payroll Corp',    'US',          'ACH',            31200.00,   5.00,  8, 'CLEARED',      NULL,                             '2026-12-10'),
('TXN-9011', 'ACC-8890', 'Nordic Shipping AS',      'Norway',      'WIRE',           72000.00,  40.00, 71, 'UNDER_REVIEW', 'Unusual corridor spike',         '2026-12-11'),
('TXN-9012', 'ACC-2019', 'Zurich Asset Mgmt',       'Switzerland', 'FX_SWAP',        19800.00,  15.00, 15, 'CLEARED',      NULL,                             '2026-12-12');

-- 4. Corporate Quarterly Financials & KPI Screening
CREATE TABLE quarterly_financials (
    report_id INTEGER PRIMARY KEY,
    company_ticker VARCHAR(12) NOT NULL,
    quarter VARCHAR(10) NOT NULL,
    revenue_m NUMERIC(12, 2) NOT NULL,
    ebitda_m NUMERIC(12, 2) NOT NULL,
    net_income_m NUMERIC(12, 2) NOT NULL,
    operating_margin_pct NUMERIC(6, 2) NOT NULL,
    debt_to_equity NUMERIC(6, 2) NOT NULL,
    roe_pct NUMERIC(6, 2) NOT NULL,
    guidance_status VARCHAR(16) NOT NULL,
    auditor_flag VARCHAR(200)
);

INSERT INTO quarterly_financials VALUES
(1,  'NVDA', '2026-Q3', 35100.00, 22815.00, 19305.00, 62.40, 0.41, 88.50, 'BEAT',   NULL),
(2,  'MSFT', '2026-Q3', 65580.00, 34100.00, 24670.00, 44.60, 0.35, 36.20, 'BEAT',   NULL),
(3,  'AAPL', '2026-Q3', 94930.00, 32270.00, 24980.00, 31.20, 1.52, 92.40, 'INLINE', NULL),
(4,  'TSLA', '2026-Q3', 25180.00,  3770.00,  1850.00,  8.40, 0.18, 12.10, 'MISS',   'Warranty reserve adjustment'),
(5,  'BA',   '2026-Q3', 17840.00, -1420.00, -3100.00, -9.80, 4.85, -24.5, 'MISS',   'Going-concern covenant review'),
(6,  'JPM',  '2026-Q3', 42650.00, 18900.00, 12900.00, 38.50, 1.24, 16.80, 'BEAT',   NULL),
(7,  'INTC', '2026-Q3', 13280.00,  1120.00, -1660.00, -4.20, 0.54, -6.40, 'MISS',   'Restructuring impairment charge'),
(8,  'LLY',  '2026-Q3', 11440.00,  4920.00,  3650.00, 36.80, 2.15, 58.90, 'BEAT',   NULL),
(9,  'XOM',  '2026-Q3', 90010.00, 17100.00,  8610.00, 14.90, 0.21, 15.20, 'INLINE', NULL),
(10, 'BABA', '2026-Q3', 33700.00,  6400.00,  4380.00, 15.10, 0.26, 11.40, 'MISS',   'Cloud segment margin dilution');
