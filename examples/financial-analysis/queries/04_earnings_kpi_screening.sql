-- Case 4: Quarterly Earnings Beat/Miss & Leverage Screening
-- Highlights:
--   1. operating_margin_pct >= 30          (High-margin compounders)
--   2. debt_to_equity > 2.0                (Elevated financial leverage)
--   3. guidance_status IN ('BEAT', 'MISS') (Earnings surprise)
--   4. auditor_flag IS NOT NULL            (Accounting / audit watch)
SELECT
    company_ticker,
    quarter,
    revenue_m,
    ebitda_m,
    net_income_m,
    operating_margin_pct,
    debt_to_equity,
    roe_pct,
    guidance_status,
    auditor_flag
FROM quarterly_financials
WHERE operating_margin_pct >= 30
   OR debt_to_equity > 2.0
   OR guidance_status IN ('BEAT', 'MISS')
   OR auditor_flag IS NOT NULL
ORDER BY operating_margin_pct DESC;
